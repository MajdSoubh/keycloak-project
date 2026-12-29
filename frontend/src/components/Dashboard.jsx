import keycloak from "../auth/keycloak";
import {
  formatDuration,
  formatUnixTime,
  secondsUntilExpiry,
} from "../auth/tokens";
import { useNow } from "../hooks/useNow";

export default function Dashboard() {
  const now = useNow(1000); // re-render every second so the remaining time stays live
  const claims = keycloak.tokenParsed ?? {};
  const remaining = Math.max(
    0,
    secondsUntilExpiry(claims, keycloak.timeSkew, now)
  );

  return (
    <section className="card">
      <h1>Dashboard</h1>
      <p className="muted">
        You are signed in. These values come from the Access Token.
      </p>

      <dl className="facts">
        <dt>Username (preferred_username)</dt>
        <dd>{claims.preferred_username ?? "-"}</dd>

        <dt>User ID (sub)</dt>
        <dd>
          <code>{claims.sub ?? "-"}</code>
        </dd>

        <dt>Email (email)</dt>
        <dd>{claims.email ?? "-"}</dd>

        <dt>Authentication status</dt>
        <dd>
          {keycloak.authenticated ? "Authenticated" : "Not authenticated"}
        </dd>

        <dt>Access Token expiry (exp)</dt>
        <dd>
          {formatUnixTime(claims.exp)}{" "}
          <span className="muted">({formatDuration(remaining)} left)</span>
        </dd>
      </dl>
    </section>
  );
}
