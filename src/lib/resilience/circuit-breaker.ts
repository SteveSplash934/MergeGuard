import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
import { AppError } from "@/lib/api/errors";
import { getServerEnv } from "@/lib/env";
import { logEvent } from "@/lib/logger";
import { emitMetric } from "@/lib/metrics";

export type CircuitService = "github" | "bedrock";
export type CircuitState = "CLOSED" | "OPEN" | "HALF_OPEN";

export interface CircuitRecord {
  pk: string;
  state: CircuitState;
  failure_count: number;
  opened_at?: number;
  next_probe_at?: number;
  updated_at: number;
}

export interface CircuitBreakerConfig {
  failureThreshold?: number;
  cooldownMs?: number;
  docClient?: Pick<DynamoDBDocumentClient, "send">;
  now?: () => number;
}

let cachedDocClient: DynamoDBDocumentClient | null = null;
function getDocClient(): DynamoDBDocumentClient {
  if (!cachedDocClient) {
    const ddb = new DynamoDBClient({ region: getServerEnv().AWS_REGION });
    cachedDocClient = DynamoDBDocumentClient.from(ddb);
  }
  return cachedDocClient;
}

/**
 * Shared DynamoDB circuit breaker for GitHub and Bedrock clients (ADR-012, ADR-034).
 */
export async function executeWithCircuitBreaker<T>(
  service: CircuitService,
  fn: () => Promise<T>,
  config: CircuitBreakerConfig = {}
): Promise<T> {
  const env = getServerEnv();
  const tableName = env.CIRCUIT_BREAKER_TABLE_NAME;
  const failureThreshold = config.failureThreshold ?? 5;
  const cooldownMs = config.cooldownMs ?? 30_000;
  const now = config.now ?? (() => Date.now());
  const client = config.docClient ?? (env.APP_ENV === "local" && !config.docClient ? null : getDocClient());

  const pk = `circuit#${service}`;
  let current: CircuitRecord = {
    pk,
    state: "CLOSED",
    failure_count: 0,
    updated_at: now(),
  };

  if (client) {
    const getRes = await client.send(
      new GetCommand({ TableName: tableName, Key: { pk } })
    );
    if (getRes.Item) {
      current = getRes.Item as CircuitRecord;
    }

    const ts = now();
    if (current.state === "OPEN") {
      if (current.next_probe_at && ts < current.next_probe_at) {
        throw new AppError(
          "SERVICE_UNAVAILABLE",
          `Upstream service ${service} is temporarily unavailable`
        );
      }
      // Transition OPEN -> HALF_OPEN for a single probe
      const halfOpenRecord: CircuitRecord = {
        pk,
        state: "HALF_OPEN",
        failure_count: current.failure_count,
        opened_at: current.opened_at,
        next_probe_at: ts + cooldownMs,
        updated_at: ts,
      };
      try {
        await client.send(
          new PutCommand({
            TableName: tableName,
            Item: halfOpenRecord,
            ConditionExpression: "attribute_not_exists(pk) OR #st = :open",
            ExpressionAttributeNames: { "#st": "state" },
            ExpressionAttributeValues: { ":open": "OPEN" },
          })
        );
        current = halfOpenRecord;
      } catch {
        throw new AppError(
          "SERVICE_UNAVAILABLE",
          `Upstream service ${service} probe already in progress`
        );
      }
    }
  }

  try {
    const result = await fn();
    if (client && (current.state !== "CLOSED" || current.failure_count > 0)) {
      await client.send(
        new PutCommand({
          TableName: tableName,
          Item: {
            pk,
            state: "CLOSED",
            failure_count: 0,
            updated_at: now(),
          } satisfies CircuitRecord,
        })
      );
    }
    return result;
  } catch (err) {
    if (client) {
      const ts = now();
      const nextFailures = current.failure_count + 1;
      const shouldOpen =
        current.state === "HALF_OPEN" || nextFailures >= failureThreshold;
      const nextState: CircuitState = shouldOpen ? "OPEN" : "CLOSED";

      await client.send(
        new PutCommand({
          TableName: tableName,
          Item: {
            pk,
            state: nextState,
            failure_count: nextFailures,
            opened_at: shouldOpen ? ts : current.opened_at,
            next_probe_at: shouldOpen ? ts + cooldownMs : undefined,
            updated_at: ts,
          } satisfies CircuitRecord,
        })
      );

      if (shouldOpen) {
        logEvent("error", {
          event: "circuit_breaker.opened",
          error_code: "SERVICE_UNAVAILABLE",
          diagnostic: `${service}:${nextState}`,
        });
        await emitMetric("CircuitBreakerOpen", 1, "Count", { Service: service });
      }
    }
    throw err;
  }
}
