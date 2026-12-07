import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { AppError } from "@/lib/api/errors";
import { errorEnvelope, resolveTraceId, successEnvelope } from "@/lib/api/handler";
import { writeAuditLog } from "@/lib/audit";
import { enqueueAnalysisJob } from "@/lib/aws/sqs";
import { getServerEnv } from "@/lib/env";
import { verifyGitHubWebhookSignature } from "@/lib/github/webhook-verify";
import { removeRepoWebhookIfOrphaned } from "@/lib/github/webhooks-manager";
import { logEvent } from "@/lib/logger";
import { emitMetric } from "@/lib/metrics";
import { getSupabaseServiceClient } from "@/lib/supabase/server";

const HANDLED_LIFECYCLE_EVENTS = new Set([
  "installation",
  "installation_repositories",
  "member",
  "team",
  "repository",
]);

const prWebhookSchema = z.object({
  action: z.string(),
  repository: z.object({
    id: z.number(),
    name: z.string(),
    full_name: z.string(),
    owner: z.object({ login: z.string() }),
  }),
  installation: z.object({ id: z.number() }).optional(),
  pull_request: z.object({
    number: z.number().int().positive(),
    title: z.string(),
    html_url: z.string().url(),
    merged: z.boolean().nullable().optional(),
    merged_at: z.string().nullable().optional(),
    merged_by: z.object({ login: z.string() }).nullable().optional(),
    user: z.object({ login: z.string() }).nullable().optional(),
    base: z.object({ ref: z.string() }),
    head: z.object({ ref: z.string(), sha: z.string().min(7) }),
  }),
});

export async function POST(req: NextRequest): Promise<NextResponse> {
  const startedAt = Date.now();
  const traceId = resolveTraceId(req);

  try {
    const env = getServerEnv();
    const rawBuffer = Buffer.from(await req.arrayBuffer());
    const sig = req.headers.get("x-hub-signature-256");
    const deliveryId = req.headers.get("x-github-delivery");
    const eventType = req.headers.get("x-github-event") ?? "";

    if (!verifyGitHubWebhookSignature(rawBuffer, sig, env.GITHUB_WEBHOOK_SECRET)) {
      logEvent("warn", {
        trace_id: traceId,
        event: "webhook.invalid_signature",
        delivery_id: deliveryId ?? undefined,
        status: 401,
        error_code: "UNAUTHORIZED",
      });
      return errorEnvelope(
        traceId,
        new AppError("UNAUTHORIZED", "Invalid webhook signature")
      );
    }

    if (!deliveryId) {
      return errorEnvelope(
        traceId,
        new AppError("VALIDATION_ERROR", "Missing X-GitHub-Delivery header", [
          { field: "X-GitHub-Delivery", message: "Required header missing" },
        ])
      );
    }

    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(rawBuffer.toString("utf8")) as Record<string, unknown>;
    } catch {
      return errorEnvelope(traceId, new AppError("MALFORMED_JSON", "Invalid JSON payload"));
    }

    const supabase = getSupabaseServiceClient();

    // Idempotency check on X-GitHub-Delivery
    const { data: existingDelivery, error: deliveryLookupErr } = await supabase
      .from("webhook_deliveries")
      .select("id, outcome")
      .eq("github_delivery_id", deliveryId)
      .maybeSingle();

    if (deliveryLookupErr) {
      return errorEnvelope(
        traceId,
        new AppError("SERVICE_UNAVAILABLE", "Database unavailable for webhook deduplication")
      );
    }

    if (existingDelivery) {
      return successEnvelope(traceId, "Duplicate delivery acknowledged", {
        outcome: "duplicate_noop",
      });
    }

    const action = typeof payload.action === "string" ? payload.action : null;

    // Lifecycle & permission events allowlist (ADR-027)
    if (HANDLED_LIFECYCLE_EVENTS.has(eventType)) {
      await handleLifecycleWebhook(supabase, eventType, action, payload);
      await supabase.from("webhook_deliveries").insert({
        github_delivery_id: deliveryId,
        event_type: eventType,
        action,
        outcome: "lifecycle_processed",
      });
      await emitMetric("WebhookAckLatencyMs", Date.now() - startedAt, "Milliseconds");
      return successEnvelope(traceId, "Lifecycle event processed", {
        outcome: "lifecycle_processed",
      });
    }

    // Unhandled verified event types return 200 OK no-op (ADR-027)
    if (eventType !== "pull_request") {
      await supabase.from("webhook_deliveries").insert({
        github_delivery_id: deliveryId,
        event_type: eventType,
        action,
        outcome: "ignored_noop",
      });
      return successEnvelope(traceId, "Event ignored", { outcome: "ignored_noop" });
    }

    const parsedPr = prWebhookSchema.safeParse(payload);
    if (!parsedPr.success) {
      return errorEnvelope(
        traceId,
        new AppError("VALIDATION_ERROR", "Invalid pull_request webhook payload")
      );
    }

    const prEvent = parsedPr.data;
    // Process only closed PRs where merged=true (ADR-027)
    if (prEvent.action !== "closed" || prEvent.pull_request.merged !== true) {
      await supabase.from("webhook_deliveries").insert({
        github_delivery_id: deliveryId,
        event_type: eventType,
        action: prEvent.action,
        outcome: "ignored_non_merged_pr",
      });
      return successEnvelope(traceId, "Non-merged pull request ignored", {
        outcome: "ignored_non_merged_pr",
      });
    }

    const { data: repoRow, error: repoErr } = await supabase
      .from("github_repositories")
      .select("id, owner, name, active_subscriber_count, installation:github_installations(github_installation_id, is_active)")
      .eq("github_repo_id", prEvent.repository.id)
      .maybeSingle();

    if (repoErr) {
      return errorEnvelope(
        traceId,
        new AppError("SERVICE_UNAVAILABLE", "Database unavailable during repository lookup")
      );
    }

    const installation = repoRow
      ? Array.isArray(repoRow.installation)
        ? repoRow.installation[0]
        : repoRow.installation
      : null;

    if (
      !repoRow ||
      repoRow.active_subscriber_count <= 0 ||
      !installation?.is_active
    ) {
      await supabase.from("webhook_deliveries").insert({
        github_delivery_id: deliveryId,
        event_type: eventType,
        action: prEvent.action,
        outcome: "ignored_no_active_subscribers",
      });
      return successEnvelope(traceId, "No active subscribers for repository", {
        outcome: "ignored_no_active_subscribers",
      });
    }

    // Check existing canonical PR (including purged tombstone check per ADR-026)
    const { data: existingPr, error: prCheckErr } = await supabase
      .from("canonical_prs")
      .select("id, lifecycle_state")
      .eq("canonical_repo_id", repoRow.id)
      .eq("pr_number", prEvent.pull_request.number)
      .eq("head_sha", prEvent.pull_request.head.sha)
      .maybeSingle();

    if (prCheckErr) {
      return errorEnvelope(
        traceId,
        new AppError("SERVICE_UNAVAILABLE", "Database unavailable during PR lookup")
      );
    }

    if (existingPr?.lifecycle_state === "purged") {
      await supabase.from("webhook_deliveries").insert({
        github_delivery_id: deliveryId,
        event_type: eventType,
        action: prEvent.action,
        canonical_pr_id: existingPr.id,
        outcome: "ignored_purged_tombstone",
      });
      return successEnvelope(traceId, "Purged PR tombstone acknowledged", {
        outcome: "ignored_purged_tombstone",
      });
    }

    let canonicalPrId = existingPr?.id;
    if (!canonicalPrId) {
      const { data: insertedPr, error: insertPrErr } = await supabase
        .from("canonical_prs")
        .insert({
          canonical_repo_id: repoRow.id,
          pr_number: prEvent.pull_request.number,
          title: prEvent.pull_request.title,
          html_url: prEvent.pull_request.html_url,
          base_branch: prEvent.pull_request.base.ref,
          head_branch: prEvent.pull_request.head.ref,
          head_sha: prEvent.pull_request.head.sha,
          author_github_login: prEvent.pull_request.user?.login ?? "unknown",
          merged_by_github_login: prEvent.pull_request.merged_by?.login ?? null,
          merged_at: prEvent.pull_request.merged_at ?? new Date().toISOString(),
          lifecycle_state: "active",
        })
        .select("id")
        .single();

      if (insertPrErr || !insertedPr) {
        return errorEnvelope(
          traceId,
          new AppError("SERVICE_UNAVAILABLE", "Failed to persist canonical PR")
        );
      }
      canonicalPrId = insertedPr.id;
    }

    // Check if version 1 report already exists (canonical identity dedupe)
    const { data: existingReport } = await supabase
      .from("pr_reports")
      .select("id")
      .eq("canonical_pr_id", canonicalPrId)
      .eq("version", 1)
      .maybeSingle();

    if (existingReport) {
      await supabase.from("webhook_deliveries").insert({
        github_delivery_id: deliveryId,
        event_type: eventType,
        action: prEvent.action,
        canonical_pr_id: canonicalPrId,
        outcome: "duplicate_canonical_pr",
      });
      return successEnvelope(traceId, "Canonical PR already tracked", {
        outcome: "duplicate_canonical_pr",
      });
    }

    // Create initial queued v1 report
    const { data: createdReport, error: reportErr } = await supabase
      .from("pr_reports")
      .insert({
        canonical_pr_id: canonicalPrId,
        version: 1,
        is_latest: false,
        supersedes_report_id: null,
        status: "queued",
      })
      .select("id")
      .single();

    if (reportErr || !createdReport) {
      return errorEnvelope(
        traceId,
        new AppError("SERVICE_UNAVAILABLE", "Failed to persist queued report")
      );
    }

    // Grant canonical PR access to all currently active subscribers (ADR-021, ADR-023)
    const { data: activeSubs } = await supabase
      .from("user_repo_subscriptions")
      .select("user_id")
      .eq("canonical_repo_id", repoRow.id)
      .eq("enabled", true)
      .eq("status", "active");

    if (activeSubs && activeSubs.length > 0) {
      await supabase.from("user_report_access").upsert(
        activeSubs.map((s) => ({
          user_id: s.user_id,
          canonical_pr_id: canonicalPrId,
          last_accessed_at: new Date().toISOString(),
        })),
        { onConflict: "user_id,canonical_pr_id" }
      );
    }

    // Record delivery idempotency row and enqueue SQS before returning 202 (ADR-020)
    const { error: delInsertErr } = await supabase.from("webhook_deliveries").insert({
      github_delivery_id: deliveryId,
      event_type: eventType,
      action: prEvent.action,
      canonical_pr_id: canonicalPrId,
      outcome: "queued",
    });

    if (delInsertErr) {
      await supabase.from("pr_reports").delete().eq("id", createdReport.id);
      return errorEnvelope(
        traceId,
        new AppError("SERVICE_UNAVAILABLE", "Failed to record webhook delivery")
      );
    }

    try {
      await enqueueAnalysisJob({
        reportId: createdReport.id,
        canonicalPrId,
        canonicalRepoId: repoRow.id,
        githubInstallationId: installation.github_installation_id as number,
        owner: repoRow.owner,
        repo: repoRow.name,
        prNumber: prEvent.pull_request.number,
      });
    } catch {
      // Roll back idempotency & queued report so GitHub retries cleanly after 503 (ADR-020)
      await supabase.from("webhook_deliveries").delete().eq("github_delivery_id", deliveryId);
      await supabase.from("pr_reports").delete().eq("id", createdReport.id);
      return errorEnvelope(
        traceId,
        new AppError("SERVICE_UNAVAILABLE", "Analysis queue temporarily unavailable")
      );
    }

    const latencyMs = Date.now() - startedAt;
    await emitMetric("WebhookAckLatencyMs", latencyMs, "Milliseconds");
    logEvent("info", {
      trace_id: traceId,
      event: "webhook.queued",
      delivery_id: deliveryId,
      repo_id: repoRow.id,
      canonical_pr_id: canonicalPrId,
      report_id: createdReport.id,
      latency_ms: latencyMs,
      status: 202,
    });

    return successEnvelope(
      traceId,
      "Pull request analysis queued",
      {
        report_id: createdReport.id,
        canonical_pr_id: canonicalPrId,
      },
      202
    );
  } catch (err) {
    logEvent("error", {
      trace_id: traceId,
      event: "webhook.error",
      status: 503,
      error_code: "SERVICE_UNAVAILABLE",
      diagnostic: err instanceof Error ? err.name : "WebhookFailure",
    });
    return errorEnvelope(
      traceId,
      new AppError("SERVICE_UNAVAILABLE", "Webhook processing temporarily unavailable")
    );
  }
}

async function handleLifecycleWebhook(
  supabase: ReturnType<typeof getSupabaseServiceClient>,
  eventType: string,
  action: string | null,
  payload: Record<string, unknown>
): Promise<void> {
  const nowIso = new Date().toISOString();
  const installationObj = payload.installation as { id?: number } | undefined;
  const repoObj = payload.repository as { id?: number } | undefined;

  if (eventType === "installation" && (action === "deleted" || action === "suspend") && installationObj?.id) {
    const { data: inst } = await supabase
      .from("github_installations")
      .update({ is_active: false, updated_at: nowIso })
      .eq("github_installation_id", installationObj.id)
      .select("id")
      .maybeSingle();

    if (inst) {
      const { data: repos } = await supabase
        .from("github_repositories")
        .select("id")
        .eq("installation_id", inst.id);

      for (const r of repos ?? []) {
        await supabase
          .from("user_repo_subscriptions")
          .update({ enabled: false, status: "installation_removed", updated_at: nowIso })
          .eq("canonical_repo_id", r.id)
          .eq("enabled", true);
        await supabase
          .from("github_repositories")
          .update({ is_active: false, active_subscriber_count: 0, webhook_active: false, updated_at: nowIso })
          .eq("id", r.id);
        await writeAuditLog(supabase, {
          actorUserId: null,
          canonicalRepoId: r.id,
          action: "installation.removed",
          resourceType: "installation",
          resourceId: inst.id,
          metadata: { event_action: action },
        });
      }
    }
    return;
  }

  if (eventType === "repository" && (action === "deleted" || action === "archived") && repoObj?.id) {
    const { data: repo } = await supabase
      .from("github_repositories")
      .update({ is_active: false, active_subscriber_count: 0, updated_at: nowIso })
      .eq("github_repo_id", repoObj.id)
      .select("id")
      .maybeSingle();

    if (repo) {
      await supabase
        .from("user_repo_subscriptions")
        .update({ enabled: false, status: "inactive", updated_at: nowIso })
        .eq("canonical_repo_id", repo.id)
        .eq("enabled", true);
      await removeRepoWebhookIfOrphaned(supabase, repo.id);
      await writeAuditLog(supabase, {
        actorUserId: null,
        canonicalRepoId: repo.id,
        action: `repository.${action}`,
        resourceType: "repository",
        resourceId: repo.id,
      });
    }
  }
}
