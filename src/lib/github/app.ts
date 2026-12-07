import { App } from "@octokit/app";
import { Octokit } from "@octokit/rest";
import { getServerEnv } from "@/lib/env";
import { executeWithCircuitBreaker } from "@/lib/resilience/circuit-breaker";

let appInstance: App | null = null;

function normalizePrivateKey(pem: string): string {
  return pem.replace(/\\n/g, "\n");
}

function getGitHubApp(): App {
  if (appInstance) return appInstance;
  const env = getServerEnv();
  if (!env.GITHUB_APP_ID || !env.GITHUB_APP_PRIVATE_KEY) {
    throw new Error("GitHub App credentials are not configured");
  }
  appInstance = new App({
    appId: env.GITHUB_APP_ID,
    privateKey: normalizePrivateKey(env.GITHUB_APP_PRIVATE_KEY),
  });
  return appInstance;
}

/**
 * Mint a short-lived GitHub App installation Octokit client on demand (ADR-010).
 * Never persists installation tokens to storage.
 */
export async function getInstallationOctokit(
  githubInstallationId: number
): Promise<Octokit> {
  return executeWithCircuitBreaker("github", async () => {
    const app = getGitHubApp();
    const octokit = await app.getInstallationOctokit(githubInstallationId);
    return octokit as unknown as Octokit;
  });
}
