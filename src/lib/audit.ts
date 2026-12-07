import type { SupabaseClient } from "@supabase/supabase-js";

export interface AuditLogInput {
  actorUserId: string | null;
  canonicalRepoId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  metadata?: Record<string, string | number | boolean | null>;
}

/**
 * Append-only audit log writer (ADR-011, ADR-018).
 * Callers must pass only sanitized non-PII / non-secret metadata.
 */
export async function writeAuditLog(
  supabase: SupabaseClient,
  entry: AuditLogInput
): Promise<void> {
  const { error } = await supabase.from("audit_logs").insert({
    actor_user_id: entry.actorUserId,
    canonical_repo_id: entry.canonicalRepoId ?? null,
    action: entry.action,
    resource_type: entry.resourceType,
    resource_id: entry.resourceId ?? null,
    metadata: entry.metadata ?? {},
  });

  if (error) {
    throw new Error(`Failed to persist audit log: ${error.code ?? "DB_ERROR"}`);
  }
}
