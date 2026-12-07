import { CloudWatchClient, PutMetricDataCommand } from "@aws-sdk/client-cloudwatch";
import { getServerEnv } from "@/lib/env";

let cwClient: CloudWatchClient | null = null;

function getCloudWatchClient(): CloudWatchClient {
  if (!cwClient) {
    cwClient = new CloudWatchClient({ region: getServerEnv().AWS_REGION });
  }
  return cwClient;
}

export type MetricUnit = "Milliseconds" | "Count" | "None";

/**
 * Emit sanitized CloudWatch SLO and operational alarm metrics (ADR-018, ADR-030, ADR-034).
 */
export async function emitMetric(
  metricName: string,
  value: number,
  unit: MetricUnit = "Count",
  dimensions: Record<string, string> = {}
): Promise<void> {
  const env = getServerEnv();
  if (env.APP_ENV === "local" && !process.env.FORCE_CLOUDWATCH_METRICS) {
    return;
  }
  try {
    await getCloudWatchClient().send(
      new PutMetricDataCommand({
        Namespace: "MergeGuard",
        MetricData: [
          {
            MetricName: metricName,
            Value: value,
            Unit: unit,
            Timestamp: new Date(),
            Dimensions: [
              { Name: "Stage", Value: env.APP_ENV },
              ...Object.entries(dimensions).map(([Name, Value]) => ({ Name, Value })),
            ],
          },
        ],
      }),
      { abortSignal: AbortSignal.timeout(3000) }
    );
  } catch {
    // Telemetry failure must never break request/worker execution
  }
}
