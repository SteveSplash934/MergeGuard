import { ChangeMessageVisibilityCommand, SQSClient } from "@aws-sdk/client-sqs";
import { filterAndBudgetDiff } from "@/lib/analysis/diff-filter";
import { runBedrockAnalysis } from "@/lib/analysis/bedrock";
import { enqueueEmailJob, type AnalysisJobMessage } from "@/lib/aws/sqs";
import { getServerEnv } from "@/lib/env";
import { getInstallationOctokit } from "@/lib/github/app";
import { logEvent } from "@/lib/logger";
import { emitMetric } from "@/lib/metrics";
import { executeWithCircuitBreaker } from "@/lib/resilience/circuit-breaker";
import { getSupabaseServiceClient } from "@/lib/supabase/server";

export interface SQSEventRecord {
  messageId: string;
  receiptHandle: string;
  body: string;
  attributes?: { ApproximateReceiveCount?: string };
}

export interface SQSBatchResponse {
  batchItemFailures: Array<{ itemIdentifier: string }>;
}

let sqsClient: SQSClient | null = null;
function getSqsClient(): SQSClient {
  if (!sqsClient) {
    sqsClient = new SQSClient({ region: getServerEnv().AWS_REGION });
  }
  return sqsClient;
}

export async function processAnalysisRecord(record: SQSEventRecord): Promise<void> {
  const startedAt = Date.now();
  const env = getServerEnv();
  const supabase = getSupabaseServiceClient();
  const msg = JSON.parse(record.body) as AnalysisJobMessage;
  const receiveCount = Number(record.attributes?.ApproximateReceiveCount ?? "1");

  const { data: report } = await supabase
    .from("pr_reports")
    .select("id, version, status, canonical_pr_id")
    .eq("id", msg.reportId)
    .maybeSingle();

  if (!report || ["completed", "partial", "failed"].includes(report.status)) {
    return;
  }

  // Enforce MAX_ANALYSES_PER_REPO_DAY=25 (ADR-029)
  const dayAgoIso = new Date(Date.now() - 86_400_000).toISOString();
  const { data: repoPrIds } = await supabase
    .from("canonical_prs")
    .select("id")
    .eq("canonical_repo_id", msg.canonicalRepoId);

  const prIdList = (repoPrIds ?? []).map((p) => p.id as string);
  const { count: dailyCount } = prIdList.length
    ? await supabase
        .from("pr_reports")
        .select("id", { count: "exact", head: true })
        .in("canonical_pr_id", prIdList)
        .in("status", ["completed", "partial", "analyzing"])
        .gte("created_at", dayAgoIso)
    : { count: 0 };

  if ((dailyCount ?? 0) >= env.MAX_ANALYSES_PER_REPO_DAY) {
    await supabase
      .from("pr_reports")
      .update({ status: "delayed", error_code: "DAILY_REPO_CAP_REACHED" })
      .eq("id", msg.reportId);

    const backoffSeconds = Math.min(900, 60 * Math.pow(2, Math.min(4, receiveCount - 1)));
    if (env.ANALYSIS_QUEUE_URL && record.receiptHandle) {
      await getSqsClient().send(
        new ChangeMessageVisibilityCommand({
          QueueUrl: env.ANALYSIS_QUEUE_URL,
          ReceiptHandle: record.receiptHandle,
          VisibilityTimeout: backoffSeconds,
        })
      );
    }
    logEvent("warn", {
      event: "worker.analysis.delayed_cap",
      repo_id: msg.canonicalRepoId,
      report_id: msg.reportId,
      error_code: "DAILY_REPO_CAP_REACHED",
    });
    throw new Error("DAILY_REPO_CAP_REACHED");
  }

  await supabase
    .from("pr_reports")
    .update({ status: "analyzing", started_at: new Date().toISOString(), error_code: null })
    .eq("id", msg.reportId);

  try {
    const { data: prRow } = await supabase
      .from("canonical_prs")
      .select("id, title, base_branch, head_branch, lifecycle_state")
      .eq("id", msg.canonicalPrId)
      .maybeSingle();

    if (!prRow || prRow.lifecycle_state === "purged") {
      return;
    }

    const octokit = await getInstallationOctokit(msg.githubInstallationId);
    const { prBody, files } = await executeWithCircuitBreaker("github", async () => {
      const [prDetail, filesRes] = await Promise.all([
        octokit.rest.pulls.get({
          owner: msg.owner,
          repo: msg.repo,
          pull_number: msg.prNumber,
        }),
        octokit.rest.pulls.listFiles({
          owner: msg.owner,
          repo: msg.repo,
          pull_number: msg.prNumber,
          per_page: 100,
        }),
      ]);
      return {
        prBody: prDetail.data.body ?? "",
        files: filesRes.data.map((f) => ({ filename: f.filename, patch: f.patch })),
      };
    });

    // Transient in-memory diff filtering (ADR-010, ADR-029)
    const filtered = filterAndBudgetDiff(files);

    const analysis = await runBedrockAnalysis({
      repoFullName: `${msg.owner}/${msg.repo}`,
      prNumber: msg.prNumber,
      prTitle: prRow.title,
      prBody,
      baseBranch: prRow.base_branch,
      headBranch: prRow.head_branch,
      filteredDiff: filtered.filteredDiff,
      validDiffLocations: filtered.validDiffLocations,
    });

    const finalStatus = filtered.isPartial ? "partial" : "completed";
    const { error: promoteErr } = await supabase.rpc("complete_report_and_promote_latest", {
      p_report_id: msg.reportId,
      p_status: finalStatus,
      p_overall_risk: analysis.payload.overall_risk,
      p_report_payload: analysis.payload,
      p_partial_metadata: filtered.partialMetadata,
      p_model_id: analysis.modelId,
      p_prompt_version: analysis.promptVersion,
      p_input_tokens: analysis.inputTokens,
      p_output_tokens: analysis.outputTokens,
    });

    if (promoteErr) {
      throw new Error(`REPORT_PROMOTE_FAILED:${promoteErr.code ?? "DB"}`);
    }

    // Decoupled email fan-out queued strictly AFTER report commit (ADR-005)
    await enqueueEmailJob({
      reportId: msg.reportId,
      canonicalPrId: msg.canonicalPrId,
      canonicalRepoId: msg.canonicalRepoId,
      overallRisk: analysis.payload.overall_risk,
      isRerun: report.version > 1,
    });

    const latencyMs = Date.now() - startedAt;
    await emitMetric("AnalysisCompletionLatencyMs", latencyMs, "Milliseconds");
    logEvent("info", {
      event: "worker.analysis.completed",
      repo_id: msg.canonicalRepoId,
      canonical_pr_id: msg.canonicalPrId,
      report_id: msg.reportId,
      status: 200,
      latency_ms: latencyMs,
      input_tokens: analysis.inputTokens,
      output_tokens: analysis.outputTokens,
    });
  } catch (err) {
    const errorCode =
      err instanceof Error ? err.message.slice(0, 64) : "ANALYSIS_FAILED";
    const maxAttempts = 4;

    if (receiveCount >= maxAttempts) {
      await supabase
        .from("pr_reports")
        .update({
          status: "failed",
          error_code: errorCode,
          completed_at: new Date().toISOString(),
        })
        .eq("id", msg.reportId);
    }

    await emitMetric("WorkerError", 1, "Count", { Worker: "analyze-pr" });
    logEvent("error", {
      event: "worker.analysis.error",
      repo_id: msg.canonicalRepoId,
      report_id: msg.reportId,
      error_code: errorCode,
    });
    throw err;
  }
}

export async function handler(event: {
  Records: SQSEventRecord[];
}): Promise<SQSBatchResponse> {
  const failures: Array<{ itemIdentifier: string }> = [];
  for (const record of event.Records) {
    try {
      await processAnalysisRecord(record);
    } catch {
      failures.push({ itemIdentifier: record.messageId });
    }
  }
  return { batchItemFailures: failures };
}
