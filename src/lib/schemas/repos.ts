import { z } from "zod";
import { paginationQuerySchema } from "@/lib/api/pagination";

export const syncInstallationsSchema = z
  .object({
    installation_id: z.coerce.number().int().positive().optional(),
  })
  .strict();

export const listReposQuerySchema = paginationQuerySchema.extend({
  search: z.string().trim().max(100).optional(),
  status: z.enum(["all", "enabled", "disabled"]).default("all"),
});

export const updateSubscriptionSchema = z
  .object({
    enabled: z.boolean().optional(),
    email_enabled: z.boolean().optional(),
    min_risk_level: z.enum(["Low", "Medium", "High", "Critical"]).optional(),
    recipient_user_ids: z.array(z.string().uuid()).max(50).optional(),
  })
  .strict()
  .refine(
    (v) =>
      v.enabled !== undefined ||
      v.email_enabled !== undefined ||
      v.min_risk_level !== undefined ||
      v.recipient_user_ids !== undefined,
    { message: "At least one subscription field must be provided" }
  );
