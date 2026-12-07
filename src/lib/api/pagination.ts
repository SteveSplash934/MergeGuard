import { z } from "zod";
import { AppError } from "@/lib/api/errors";

export const DEFAULT_PAGE_LIMIT = 25;
export const MAX_PAGE_LIMIT = 100;

const cursorPayloadSchema = z.object({
  created_at: z.string().datetime(),
  id: z.string().uuid(),
});

export type KeysetCursor = z.infer<typeof cursorPayloadSchema>;

export const paginationQuerySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1, "limit must be at least 1")
    .max(MAX_PAGE_LIMIT, `limit cannot exceed ${MAX_PAGE_LIMIT}`)
    .default(DEFAULT_PAGE_LIMIT),
});

export function encodeCursor(cursor: KeysetCursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

export function decodeCursor(rawCursor: string): KeysetCursor {
  try {
    const decoded = Buffer.from(rawCursor, "base64url").toString("utf8");
    const json = JSON.parse(decoded);
    const parsed = cursorPayloadSchema.safeParse(json);
    if (!parsed.success) {
      throw new AppError("VALIDATION_ERROR", "Invalid pagination cursor", [
        { field: "cursor", message: "Cursor payload is malformed" },
      ]);
    }
    return parsed.data;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError("VALIDATION_ERROR", "Invalid pagination cursor", [
      { field: "cursor", message: "Cursor could not be decoded" },
    ]);
  }
}

export function buildKeysetPage<T extends { created_at: string; id: string }>(
  rows: T[],
  limit: number
): { items: T[]; next_cursor: string | null } {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const last = items[items.length - 1];
  const next_cursor =
    hasMore && last ? encodeCursor({ created_at: last.created_at, id: last.id }) : null;
  return { items, next_cursor };
}
