/**
 * Seconds until the token expires, corrected with Keycloak's measured clock
 * skew (keycloak.timeSkew = local time - token iat, in seconds).
 */
export function secondsUntilExpiry(
  parsedToken,
  timeSkew = 0,
  nowMs = Date.now()
) {
  if (!parsedToken || typeof parsedToken.exp !== "number") {
    return 0;
  }
  return parsedToken.exp - Math.floor(nowMs / 1000) + (timeSkew ?? 0);
}

export function formatDuration(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
}

export function formatUnixTime(unixSeconds) {
  if (typeof unixSeconds !== "number") {
    return "-";
  }
  return `${new Date(
    unixSeconds * 1000
  ).toLocaleTimeString()} (epoch ${unixSeconds})`;
}
