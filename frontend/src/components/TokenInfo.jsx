import keycloak from "../auth/keycloak";
import {
  formatDuration,
  formatUnixTime,
  secondsUntilExpiry,
} from "../auth/tokens";
import { useNow } from "../hooks/useNow";

// OAuth 2.0 token_type returned by Keycloak's token endpoint.
const TOKEN_TYPE = "Bearer";

export default function TokenInfo() {
  const now = useNow(1000);
  const claims = keycloak.tokenParsed ?? {};
  const remaining = Math.max(
    0,
    secondsUntilExpiry(claims, keycloak.timeSkew, now)
  );
  const hasRefreshToken = Boolean(keycloak.refreshToken);
  const lifetimeSeconds =
    typeof claims.exp === "number" && typeof claims.iat === "number"
      ? claims.exp - claims.iat
      : null;

  return (
    <section className="card">
      <h1>Token Information</h1>

      <dl className="facts">
        <dt>Access Token</dt>
        <dd>
          <code className="token-value">{keycloak.token ?? "-"}</code>
        </dd>

        <dt>Token Type</dt>
        <dd>{TOKEN_TYPE}</dd>

        <dt>Issued at (iat)</dt>
        <dd>{formatUnixTime(claims.iat)}</dd>

        <dt>Expires at (exp)</dt>
        <dd>{formatUnixTime(claims.exp)}</dd>

        <dt>Lifetime (exp - iat)</dt>
        <dd>{lifetimeSeconds === null ? "-" : `${lifetimeSeconds} seconds`}</dd>

        <dt>Remaining time</dt>
        <dd>
          {formatDuration(remaining)}{" "}
          <span className="muted">({remaining} seconds)</span>
        </dd>

        <dt>Refresh Token available</dt>
        <dd>{hasRefreshToken ? "Yes" : "No"}</dd>
      </dl>

      <p className="hint">
        The Refresh Token value is never displayed, logged, or stored by this
        app. The Access Token is kept in memory only and is renewed
        automatically when 30 seconds or fewer remain, and before every API
        call.
      </p>
    </section>
  );
}
