import { AppError } from "@/lib/api/errors";
import { fetchWithTimeout } from "@/lib/http";
import { executeWithCircuitBreaker } from "@/lib/resilience/circuit-breaker";

export interface GitHubUserInstallation {
  id: number;
  account: {
    login: string;
    type: string;
  };
}

export interface GitHubRepoSummary {
  id: number;
  name: string;
  full_name: string;
  owner: { login: string };
  private: boolean;
  default_branch: string;
  permissions?: {
    admin?: boolean;
    maintain?: boolean;
    push?: boolean;
    pull?: boolean;
  };
}

/**
 * Verify installation ownership using the authenticated user's GitHub OAuth token
 * via GET /user/installations (ADR-001). Never trusts query params alone.
 */
export async function verifyUserInstallations(
  userOAuthToken: string
): Promise<GitHubUserInstallation[]> {
  return executeWithCircuitBreaker("github", async () => {
    const res = await fetchWithTimeout("https://api.github.com/user/installations?per_page=100", {
      headers: {
        Authorization: `Bearer ${userOAuthToken}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
    });
    if (res.status === 401 || res.status === 403) {
      throw new AppError(
        "GITHUB_PERMISSION_REQUIRED",
        "GitHub authorization expired or insufficient"
      );
    }
    if (!res.ok) {
      throw new AppError("SERVICE_UNAVAILABLE", "GitHub installation verification unavailable");
    }
    const body = (await res.json()) as { installations?: GitHubUserInstallation[] };
    return body.installations ?? [];
  });
}

/**
 * List repositories accessible to the user within a specific installation,
 * filtered strictly to admin or maintainer permission.
 */
export async function listUserInstallationRepos(
  userOAuthToken: string,
  githubInstallationId: number
): Promise<GitHubRepoSummary[]> {
  return executeWithCircuitBreaker("github", async () => {
    const repos: GitHubRepoSummary[] = [];
    let page = 1;
    while (page <= 10) {
      const res = await fetchWithTimeout(
        `https://api.github.com/user/installations/${githubInstallationId}/repositories?per_page=100&page=${page}`,
        {
          headers: {
            Authorization: `Bearer ${userOAuthToken}`,
            Accept: "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
          },
        }
      );
      if (res.status === 401 || res.status === 403) {
        throw new AppError(
          "GITHUB_PERMISSION_REQUIRED",
          "GitHub authorization expired or insufficient"
        );
      }
      if (!res.ok) {
        throw new AppError("SERVICE_UNAVAILABLE", "GitHub repository listing unavailable");
      }
      const body = (await res.json()) as { repositories?: GitHubRepoSummary[] };
      const batch = body.repositories ?? [];
      for (const r of batch) {
        if (r.permissions?.admin || r.permissions?.maintain) {
          repos.push(r);
        }
      }
      if (batch.length < 100) break;
      page += 1;
    }
    return repos;
  });
}

/**
 * Live check verifying caller currently holds admin or maintainer permission on the repo (ADR-016).
 */
export async function checkUserRepoAdminOrMaintainer(
  userOAuthToken: string,
  owner: string,
  repo: string
): Promise<boolean> {
  return executeWithCircuitBreaker("github", async () => {
    const res = await fetchWithTimeout(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
      {
        headers: {
          Authorization: `Bearer ${userOAuthToken}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
        },
      }
    );
    if (res.status === 404 || res.status === 403 || res.status === 401) {
      return false;
    }
    if (!res.ok) {
      throw new AppError("SERVICE_UNAVAILABLE", "Unable to verify GitHub repository permissions");
    }
    const data = (await res.json()) as GitHubRepoSummary;
    return Boolean(data.permissions?.admin || data.permissions?.maintain);
  });
}
