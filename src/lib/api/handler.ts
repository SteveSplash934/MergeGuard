import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z, type ZodTypeAny } from "zod";
import { AppError, type ValidationDetail } from "@/lib/api/errors";
import { logEvent } from "@/lib/logger";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface ApiContext {
  traceId: string;
}

export interface ApiSuccessResult<T = unknown> {
  status?: number;
  message: string;
  data?: T;
}

export function resolveTraceId(req: NextRequest): string {
  const candidate = req.headers.get("x-request-id")?.trim();
  if (candidate && UUID_REGEX.test(candidate)) {
    return candidate;
  }
  return crypto.randomUUID();
}

export function successEnvelope<T>(
  traceId: string,
  message: string,
  data?: T,
  status = 200
): NextResponse {
  if (status === 204) {
    return new NextResponse(null, {
      status: 204,
      headers: { "X-Trace-Id": traceId },
    });
  }
  const body =
    data === undefined
      ? { success: true, message, meta: { trace_id: traceId } }
      : { success: true, message, meta: { trace_id: traceId }, data };
  return NextResponse.json(body, {
    status,
    headers: { "X-Trace-Id": traceId },
  });
}

export function errorEnvelope(traceId: string, err: AppError): NextResponse {
  const errorPayload: {
    code: string;
    message: string;
    trace_id: string;
    details?: ValidationDetail[];
  } = {
    code: err.code,
    message: err.message,
    trace_id: traceId,
  };
  if (err.details && err.details.length > 0) {
    errorPayload.details = err.details;
  }
  return NextResponse.json(
    { success: false, error: errorPayload },
    {
      status: err.status,
      headers: { "X-Trace-Id": traceId },
    }
  );
}

/** Parse JSON request body safely and validate against Zod schema with safeParse (ADR-022). */
export async function parseJsonBody<T extends ZodTypeAny>(
  req: NextRequest,
  schema: T
): Promise<z.infer<T>> {
  let raw: unknown;
  try {
    const text = await req.text();
    raw = text.length === 0 ? {} : JSON.parse(text);
  } catch {
    throw new AppError("MALFORMED_JSON", "Request body is not valid JSON");
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const details: ValidationDetail[] = parsed.error.issues.map((issue) => ({
      field: issue.path.join(".") || "body",
      message: issue.message,
    }));
    throw new AppError("VALIDATION_ERROR", "Request validation failed", details);
  }
  return parsed.data;
}

/** Validate URL search parameters against Zod schema with safeParse (ADR-022). */
export function parseSearchParams<T extends ZodTypeAny>(
  req: NextRequest,
  schema: T
): z.infer<T> {
  const raw: Record<string, string> = {};
  req.nextUrl.searchParams.forEach((value, key) => {
    raw[key] = value;
  });

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const details: ValidationDetail[] = parsed.error.issues.map((issue) => ({
      field: issue.path.join(".") || "query",
      message: issue.message,
    }));
    throw new AppError("VALIDATION_ERROR", "Query parameter validation failed", details);
  }
  return parsed.data;
}

/**
 * Mandatory wrapper for Next.js App Router Route Handlers (ADR-020, ADR-022).
 * Enforces UUID trace IDs, standard JSON envelope, and sanitized error logging.
 */
export function withApiHandler<
  TParams extends Record<string, string> = Record<string, string>,
>(
  handler: (
    req: NextRequest,
    ctx: ApiContext & { params: TParams }
  ) => Promise<ApiSuccessResult | NextResponse>
) {
  return async (
    req: NextRequest,
    routeContext: { params: Promise<TParams> }
  ): Promise<NextResponse> => {
    const startedAt = Date.now();
    const traceId = resolveTraceId(req);

    try {
      const resolvedParams = routeContext?.params
        ? await routeContext.params
        : ({} as TParams);
      const result = await handler(req, { traceId, params: resolvedParams });
      const latencyMs = Date.now() - startedAt;

      if (result instanceof NextResponse) {
        result.headers.set("X-Trace-Id", traceId);
        logEvent("info", {
          trace_id: traceId,
          event: "api.request",
          method: req.method,
          path: req.nextUrl.pathname,
          status: result.status,
          latency_ms: latencyMs,
        });
        return result;
      }

      const status = result.status ?? 200;
      const response = successEnvelope(traceId, result.message, result.data, status);
      logEvent("info", {
        trace_id: traceId,
        event: "api.request",
        method: req.method,
        path: req.nextUrl.pathname,
        status,
        latency_ms: latencyMs,
      });
      return response;
    } catch (err) {
      const latencyMs = Date.now() - startedAt;
      const appErr =
        err instanceof AppError
          ? err
          : new AppError("INTERNAL_SERVER_ERROR", "An unexpected error occurred");

      logEvent(appErr.status >= 500 ? "error" : "warn", {
        trace_id: traceId,
        event: "api.error",
        method: req.method,
        path: req.nextUrl.pathname,
        status: appErr.status,
        latency_ms: latencyMs,
        error_code: appErr.code,
        diagnostic: err instanceof Error ? err.name : "UnknownError",
      });

      return errorEnvelope(traceId, appErr);
    }
  };
}
