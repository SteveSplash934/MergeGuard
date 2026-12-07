import { z } from "zod";
import { paginationQuerySchema } from "@/lib/api/pagination";

export const listReportsQuerySchema = paginationQuerySchema.extend({
  repo_id: z.string().uuid().optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  risk: z.enum(["Low", "Medium", "High", "Critical"]).optional(),
  status: z
    .enum(["queued", "analyzing", "delayed", "completed", "partial", "failed"])
    .optional(),
  q: z.string().trim().max(120).optional(),
  latest_only: z.coerce.boolean().optional(),
});

export const listAuditLogsQuerySchema = paginationQuerySchema.extend({
  action: z.string().trim().max(80).optional(),
  resource_type: z.string().trim().max(60).optional(),
});

export const rerunReportSchema = z.object({}).strict().optional();
