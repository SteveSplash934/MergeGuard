import crypto from "node:crypto";
import { betterAuth } from "better-auth";
import { Pool } from "pg";
import { encryptToken } from "@/lib/crypto";
import { getServerEnv } from "@/lib/env";

let pool: Pool | null = null;
function getPgPool(): Pool {
  if (pool) return pool;
  pool = new Pool({
    connectionString: getServerEnv().DATABASE_URL,
    max: 5,
  });
  return pool;
}

function maybeEncryptToken(token: string | null | undefined): string | null | undefined {
  if (!token) return token;
  const env = getServerEnv();
  if (!env.ENCRYPTION_KEY) return token;
  if (token.startsWith("v1:")) return token;
  return encryptToken(token);
}

let authInstance: ReturnType<typeof createAuth> | null = null;

function createAuth() {
  const env = getServerEnv();
  return betterAuth({
    database: getPgPool(),
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    socialProviders: {
      github: {
        clientId: env.GITHUB_APP_CLIENT_ID || "local-client-id",
        clientSecret: env.GITHUB_APP_CLIENT_SECRET || "local-client-secret",
        scope: ["read:user", "user:email"],
      },
    },
    advanced: {
      database: {
        generateId: () => crypto.randomUUID(),
      },
    },
    databaseHooks: {
      account: {
        create: {
          before: async (account) => ({
            data: {
              ...account,
              accessToken: maybeEncryptToken(account.accessToken),
              refreshToken: maybeEncryptToken(account.refreshToken),
            },
          }),
        },
        update: {
          before: async (account) => ({
            data: {
              ...account,
              accessToken: maybeEncryptToken(account.accessToken),
              refreshToken: maybeEncryptToken(account.refreshToken),
            },
          }),
        },
      },
    },
  });
}

export function getAuth() {
  if (!authInstance) {
    authInstance = createAuth();
  }
  return authInstance;
}
