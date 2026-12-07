import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AppError } from "@/lib/api/errors";
import { parseJsonBody, withApiHandler } from "@/lib/api/handler";
import { buildKeysetPage, decodeCursor, encodeCursor } from "@/lib/api/pagination";

const emptyCtx = { params: Promise.resolve({}) };

describe("withApiHandler & keyset pagination", () => {
  it("wraps success response with trace_id envelope and header", async () => {
    const handler = withApiHandler(async () => ({
      status: 202,
      message: "Queued",
      data: { ok: true },
    }));
    const req = new NextRequest("http://localhost/api/test", { method: "POST" });
    const res = await handler(req, emptyCtx);
    const body = await res.json();

    expect(res.status).toBe(202);
    expect(res.headers.get("X-Trace-Id")).toBeTruthy();
    expect(body.success).toBe(true);
    expect(body.meta.trace_id).toBe(res.headers.get("X-Trace-Id"));
    expect(body.data).toEqual({ ok: true });
  });

  it("maps malformed JSON to 400 and Zod issues to 422", async () => {
    const handler = withApiHandler(async (req) => {
      const data = await parseJsonBody(req, z.object({ enabled: z.boolean() }));
      return { message: "OK", data };
    });

    const badJsonReq = new NextRequest("http://localhost/api/test", {
      method: "POST",
      body: "{bad",
    });
    const badJsonRes = await handler(badJsonReq, emptyCtx);
    expect(badJsonRes.status).toBe(400);
    expect((await badJsonRes.json()).error.code).toBe("MALFORMED_JSON");

    const badSchemaReq = new NextRequest("http://localhost/api/test", {
      method: "POST",
      body: JSON.stringify({ enabled: "nope" }),
    });
    const badSchemaRes = await handler(badSchemaReq, emptyCtx);
    const badSchemaBody = await badSchemaRes.json();
    expect(badSchemaRes.status).toBe(422);
    expect(badSchemaBody.error.code).toBe("VALIDATION_ERROR");
    expect(badSchemaBody.error.details[0].field).toBe("enabled");
  });

  it("sanitizes unexpected errors to 500 without leaking internals", async () => {
    const handler = withApiHandler(async () => {
      throw new Error("SELECT * FROM secret_table arn:aws:sqs:us-east-1:123:q");
    });
    const res = await handler(new NextRequest("http://localhost/api/test"), emptyCtx);
    const body = await res.json();
    expect(res.status).toBe(500);
    expect(body.error.code).toBe("INTERNAL_SERVER_ERROR");
    expect(body.error.message).not.toContain("SELECT");
    expect(body.error.message).not.toContain("arn:aws");
  });

  it("rejects invalid cursors and preserves keyset order", () => {
    const c = encodeCursor({
      created_at: "2026-01-01T00:00:00.000Z",
      id: "11111111-1111-4111-8111-111111111111",
    });
    expect(decodeCursor(c).id).toBe("11111111-1111-4111-8111-111111111111");
    expect(() => decodeCursor("tampered")).toThrowError(AppError);

    const rows = [
      { created_at: "2026-01-03T00:00:00.000Z", id: "11111111-1111-4111-8111-111111111113" },
      { created_at: "2026-01-02T00:00:00.000Z", id: "11111111-1111-4111-8111-111111111112" },
      { created_at: "2026-01-01T00:00:00.000Z", id: "11111111-1111-4111-8111-111111111111" },
    ];
    const page = buildKeysetPage(rows, 2);
    expect(page.items).toHaveLength(2);
    expect(page.next_cursor).toBeTruthy();
  });
});
