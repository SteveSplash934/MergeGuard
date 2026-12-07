import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/api/errors";
import {
  executeWithCircuitBreaker,
  type CircuitRecord,
} from "@/lib/resilience/circuit-breaker";

function makeMemoryDdb() {
  const store = new Map<string, CircuitRecord>();
  return {
    store,
    client: {
      send: async (cmd: unknown) => {
        const c = cmd as { input?: Record<string, unknown> };
        const input = c.input ?? {};
        if ("Key" in input) {
          const key = (input.Key as { pk: string }).pk;
          return { Item: store.get(key) };
        }
        if ("Item" in input) {
          const item = input.Item as CircuitRecord;
          if (input.ConditionExpression && store.get(item.pk)?.state !== "OPEN") {
            throw new Error("ConditionalCheckFailedException");
          }
          store.set(item.pk, item);
          return {};
        }
        return {};
      },
    },
  };
}

describe("DynamoDB circuit breaker", () => {
  it("transitions CLOSED -> OPEN -> HALF_OPEN -> CLOSED", async () => {
    const { store, client } = makeMemoryDdb();
    let clock = 1_000;
    const opts = {
      failureThreshold: 2,
      cooldownMs: 10_000,
      docClient: client,
      now: () => clock,
    };

    // 2 failures open the breaker
    await expect(
      executeWithCircuitBreaker("bedrock", async () => {
        throw new Error("boom");
      }, opts)
    ).rejects.toThrow("boom");
    expect(store.get("circuit#bedrock")?.state).toBe("CLOSED");

    await expect(
      executeWithCircuitBreaker("bedrock", async () => {
        throw new Error("boom2");
      }, opts)
    ).rejects.toThrow("boom2");
    expect(store.get("circuit#bedrock")?.state).toBe("OPEN");

    // Fast-fail while cooldown active
    await expect(
      executeWithCircuitBreaker("bedrock", async () => "ok", opts)
    ).rejects.toThrowError(AppError);

    // Advance past cooldown -> HALF_OPEN probe succeeds -> CLOSED
    clock += 11_000;
    const res = await executeWithCircuitBreaker("bedrock", async () => "recovered", opts);
    expect(res).toBe("recovered");
    expect(store.get("circuit#bedrock")?.state).toBe("CLOSED");
    expect(store.get("circuit#bedrock")?.failure_count).toBe(0);
  });
});
