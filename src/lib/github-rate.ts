export interface GitHubRateSnapshot {
  remaining: number | null;
  resetAt: Date | null;
}

/** Parse standard GitHub REST rate-limit headers without throwing on missing or malformed values. */
export function parseGitHubRateLimit(headers: Headers): GitHubRateSnapshot {
  const remainingHeader = headers.get("x-ratelimit-remaining");
  const resetHeader = headers.get("x-ratelimit-reset");
  const remainingValue = remainingHeader === null ? Number.NaN : Number(remainingHeader);
  const resetSeconds = resetHeader === null ? Number.NaN : Number(resetHeader);
  return {
    remaining: Number.isInteger(remainingValue) && remainingValue >= 0 ? remainingValue : null,
    resetAt: Number.isFinite(resetSeconds) && resetSeconds > 0 ? new Date(resetSeconds * 1000) : null,
  };
}
