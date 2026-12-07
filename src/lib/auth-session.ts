import { headers } from "next/headers";
import { NextRequest } from "next/server";
import { AppError } from "@/lib/api/errors";
import { getAuth } from "@/lib/auth";
import { decryptToken } from "@/lib/crypto";
import { getServerEnv } from "@/lib/env";
import { getSupabaseServiceClient } from "@/lib/supabase/server";

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  image?: string | null;
}

export interface ActiveSession {
  user: AuthenticatedUser;
  session: {
    id: string;
    createdAt: Date;
    updatedAt: Date;
    expiresAt: Date;
  };
}

/** Verify Better Auth session from request or Next headers. Throws 401 UNAUTHORIZED if missing. */
export async function requireSession(req?: NextRequest): Promise<ActiveSession> {
  const hdrs = req ? req.headers : await headers();
  const result = await getAuth().api.getSession({ headers: hdrs });
  if (!result || !result.user || !result.session) {
    throw new AppError("UNAUTHORIZED", "Authentication required");
  }
  return {
    user: {
      id: result.user.id,
      email: result.user.email,
      name: result.user.name,
      image: result.user.image,
    },
    session: {
      id: result.session.id,
      createdAt: new Date(result.session.createdAt),
      updatedAt: new Date(result.session.updatedAt),
      expiresAt: new Date(result.session.expiresAt),
    },
  };
}

/**
 * Enforce fresh authentication for sensitive operations like account deletion (ADR-011).
 */
export async function requireFreshSession(
  req: NextRequest,
  maxAgeSeconds = 300
): Promise<ActiveSession> {
  const active = await requireSession(req);
  const ageSeconds = (Date.now() - active.session.createdAt.getTime()) / 1000;
  if (ageSeconds > maxAgeSeconds) {
    throw new AppError(
      "FORBIDDEN",
      "Fresh authentication is required before deleting your account"
    );
  }
  return active;
}

/** Retrieve and decrypt caller's persisted GitHub OAuth access token (ADR-010). */
export async function getUserGitHubToken(userId: string): Promise<string> {
  const supabase = getSupabaseServiceClient();
  const { data, error } = await supabase
    .from("account")
    .select("accessToken")
    .eq("userId", userId)
    .eq("providerId", "github")
    .maybeSingle();

  if (error || !data?.accessToken) {
    throw new AppError(
      "GITHUB_PERMISSION_REQUIRED",
      "GitHub account authorization is missing or expired"
    );
  }

  const raw = data.accessToken as string;
  if (raw.startsWith("v1:")) {
    if (!getServerEnv().ENCRYPTION_KEY) {
      throw new AppError("INTERNAL_SERVER_ERROR", "Server token decryption is unconfigured");
    }
    return decryptToken(raw);
  }
  return raw;
}
