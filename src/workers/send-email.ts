import { RISK_RANK, type ReportPayloadV1, type RiskSeverity } from "@/lib/analysis/schema";
import type { EmailJobMessage } from "@/lib/aws/sqs";
import { getResendClient } from "@/lib/email/resend";
import { buildReportEmailContent } from "@/lib/email/template";
import { getServerEnv } from "@/lib/env";
import { logEvent } from "@/lib/logger";
import { emitMetric } from "@/lib/metrics";
import { getSupabaseServiceClient } from "@/lib/supabase/server";
import type { SQSBatchResponse, SQSEventRecord } from "@/workers/analyze-pr";

export interface EmailSendFn {
  (params: { to: string; subject: string; html: string; text: string }): Promise<void>;
}

export function meetsRiskThreshold(
  overallRisk: RiskSeverity,
  minRiskLevel: RiskSeverity
): boolean {
  return RISK_RANK[overallRisk] >= RISK_RANK[minRiskLevel];
}

/**
 * Decoupled Resend email fan-out worker (ADR-005, ADR-009, ADR-015).
 * Targets strictly active registered MergeGuard users in subscription_recipients
 * whose subscription is active, email_enabled=true, and overall_risk >= min_risk_level.
 */
export async function processEmailRecord(
  record: SQSEventRecord,
  sendFn?: EmailSendFn
): Promise<void> {
  const env = getServerEnv();
  const supabase = getSupabaseServiceClient();
  const msg = JSON.parse(record.body) as EmailJobMessage;

  const { data: report } = await supabase
    .from("pr_reports")
    .select("id, status, overall_risk, report_payload")
    .eq("id", msg.reportId)
    .maybeSingle();

  if (!report || !["completed", "partial"].includes(report.status) || !report.overall_risk) {
    return;
  }

  const { data: pr } = await supabase
    .from("canonical_prs")
    .select("id, pr_number, title, html_url, lifecycle_state, repo:github_repositories(full_name)")
    .eq("id", msg.canonicalPrId)
    .maybeSingle();

  if (!pr || pr.lifecycle_state === "purged") {
    return;
  }

  const repo = Array.isArray(pr.repo) ? pr.repo[0] : pr.repo;
  const overallRisk = report.overall_risk as RiskSeverity;
  const payload = report.report_payload as ReportPayloadV1;

  // Query subscriptions active for this repository with email_enabled = true
  const { data: subs } = await supabase
    .from("user_repo_subscriptions")
    .select("id, email_enabled, min_risk_level")
    .eq("canonical_repo_id", msg.canonicalRepoId)
    .eq("enabled", true)
    .eq("status", "active")
    .eq("email_enabled", true);

  const eligibleSubIds = (subs ?? [])
    .filter((s) => meetsRiskThreshold(overallRisk, s.min_risk_level as RiskSeverity))
    .map((s) => s.id as string);

  if (eligibleSubIds.length === 0) {
    return;
  }

  const { data: recipientRows } = await supabase
    .from("subscription_recipients")
    .select("user_id, recipient:user(id, email)")
    .in("subscription_id", eligibleSubIds);

  // Deduplicate active registered user recipients across shared subscriptions
  const recipientMap = new Map<string, string>();
  for (const row of recipientRows ?? []) {
    const userObj = Array.isArray(row.recipient) ? row.recipient[0] : row.recipient;
    if (userObj?.id && userObj?.email) {
      recipientMap.set(userObj.id as string, userObj.email as string);
    }
  }

  if (recipientMap.size === 0) {
    return;
  }

  const appUrl = env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  const emailContent = buildReportEmailContent({
    repoFullName: repo?.full_name ?? "repository",
    prNumber: pr.pr_number,
    prTitle: pr.title,
    prUrl: pr.html_url,
    reportUrl: `${appUrl}/reports/${report.id}`,
    overallRisk,
    isPartial: report.status === "partial",
    payload,
  });

  const deliver: EmailSendFn =
    sendFn ??
    (async ({ to, subject, html, text }) => {
      const resend = getResendClient();
      const res = await resend.emails.send({
        from: env.RESEND_FROM_EMAIL,
        to,
        subject,
        html,
        text,
      });
      if (res.error) {
        throw new Error(res.error.name || "RESEND_SEND_FAILED");
      }
    });

  let anyFailed = false;
  for (const [recipientUserId, recipientEmail] of recipientMap.entries()) {
    const { data: existingDelivery } = await supabase
      .from("report_deliveries")
      .select("id, status, attempt_count")
      .eq("report_id", report.id)
      .eq("recipient_user_id", recipientUserId)
      .maybeSingle();

    if (existingDelivery?.status === "sent") {
      continue;
    }

    const nextAttempt = (existingDelivery?.attempt_count ?? 0) + 1;
    await supabase.from("report_deliveries").upsert(
      {
        report_id: report.id,
        recipient_user_id: recipientUserId,
        status: "pending",
        attempt_count: nextAttempt,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "report_id,recipient_user_id" }
    );

    try {
      await deliver({
        to: recipientEmail,
        subject: emailContent.subject,
        html: emailContent.html,
        text: emailContent.text,
      });

      await supabase
        .from("report_deliveries")
        .update({
          status: "sent",
          last_error_code: null,
          sent_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("report_id", report.id)
        .eq("recipient_user_id", recipientUserId);
    } catch (err) {
      anyFailed = true;
      const errCode = err instanceof Error ? err.message.slice(0, 64) : "EMAIL_FAILED";
      await supabase
        .from("report_deliveries")
        .update({
          status: "failed",
          last_error_code: errCode,
          updated_at: new Date().toISOString(),
        })
        .eq("report_id", report.id)
        .eq("recipient_user_id", recipientUserId);

      await emitMetric("WorkerError", 1, "Count", { Worker: "send-email" });
      logEvent("error", {
        event: "worker.email.failed",
        report_id: report.id,
        user_id: recipientUserId,
        error_code: errCode,
      });
    }
  }

  if (anyFailed) {
    throw new Error("PARTIAL_EMAIL_DELIVERY_FAILURE");
  }
}

export async function handler(event: {
  Records: SQSEventRecord[];
}): Promise<SQSBatchResponse> {
  const failures: Array<{ itemIdentifier: string }> = [];
  for (const record of event.Records) {
    try {
      await processEmailRecord(record);
    } catch {
      failures.push({ itemIdentifier: record.messageId });
    }
  }
  return { batchItemFailures: failures };
}
