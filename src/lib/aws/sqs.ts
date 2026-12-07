import { SQSClient, SendMessageCommand } from "@aws-sdk/client-sqs";
import { getServerEnv } from "@/lib/env";

let sqsClient: SQSClient | null = null;

function getSqsClient(): SQSClient {
  if (!sqsClient) {
    sqsClient = new SQSClient({ region: getServerEnv().AWS_REGION });
  }
  return sqsClient;
}

export interface AnalysisJobMessage {
  reportId: string;
  canonicalPrId: string;
  canonicalRepoId: string;
  githubInstallationId: number;
  owner: string;
  repo: string;
  prNumber: number;
  attempt?: number;
}

export interface EmailJobMessage {
  reportId: string;
  canonicalPrId: string;
  canonicalRepoId: string;
  overallRisk: "Low" | "Medium" | "High" | "Critical";
  isRerun: boolean;
}

function resolveQueueUrl(kind: "analysis" | "email"): string {
  const env = getServerEnv();
  return kind === "analysis" ? env.ANALYSIS_QUEUE_URL : env.EMAIL_QUEUE_URL;
}

export async function enqueueAnalysisJob(
  message: AnalysisJobMessage,
  delaySeconds = 0
): Promise<void> {
  const queueUrl = resolveQueueUrl("analysis");
  if (!queueUrl) {
    throw new Error("ANALYSIS_QUEUE_URL is not configured");
  }
  await getSqsClient().send(
    new SendMessageCommand({
      QueueUrl: queueUrl,
      MessageBody: JSON.stringify(message),
      DelaySeconds: Math.min(900, Math.max(0, delaySeconds)),
    }),
    { abortSignal: AbortSignal.timeout(4000) }
  );
}

export async function enqueueEmailJob(message: EmailJobMessage): Promise<void> {
  const queueUrl = resolveQueueUrl("email");
  if (!queueUrl) {
    throw new Error("EMAIL_QUEUE_URL is not configured");
  }
  await getSqsClient().send(
    new SendMessageCommand({
      QueueUrl: queueUrl,
      MessageBody: JSON.stringify(message),
    }),
    { abortSignal: AbortSignal.timeout(4000) }
  );
}
