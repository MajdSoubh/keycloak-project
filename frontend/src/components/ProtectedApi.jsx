import { useState } from "react";
import keycloak from "../auth/keycloak";
import { secondsUntilExpiry } from "../auth/tokens";
import { useAuth } from "../auth/context";
import { useNow } from "../hooks/useNow";

export default function ProtectedApi() {
  const { refreshAccessToken } = useAuth();
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const now = useNow(1000);
  const remaining = Math.max(
    0,
    secondsUntilExpiry(keycloak.tokenParsed, keycloak.timeSkew, now)
  );

  async function callProtectedApi() {
    setLoading(true);
    setError("");
    setResult(null);

    // 1) Check validity before calling the API: renews if <= 30 seconds remain.
    //    Never send an expired or almost-expired Access Token.
    const fresh = await refreshAccessToken();
    if (!fresh) {
      // Session lost: AuthProvider switches to the login page.
      return;
    }

    try {
      // 2) Send the (possibly just renewed) Access Token as a Bearer token.
      const response = await fetch("/api/protected", {
        headers: { Authorization: `Bearer ${keycloak.token}` },
      });
      const body = await response.json().catch(() => ({}));

      if (!response.ok) {
        setError(
          `Backend responded with ${response.status}: ${
            body.reason ?? body.error ?? "request failed"
          }`
        );
        return;
      }

      setResult(body);
    } catch {
      setError("Could not reach the backend. Is it running on port 3001?");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="card">
      <h1>Protected API</h1>
      <p>
        Calls <code>GET /api/protected</code> on the backend. The backend
        verifies the Access Token signature, issuer, audience, and expiry before
        answering.
      </p>
      <p className="muted">
        Access Token remaining: <strong>{remaining}s</strong> - if it is 30
        seconds or less, it is renewed before the request is sent.
      </p>

      <button
        type="button"
        className="primary"
        onClick={callProtectedApi}
        disabled={loading}
      >
        {loading ? "Calling..." : "Call protected API"}
      </button>

      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}

      {result && (
        <>
          <h2>Backend response</h2>
          <pre className="result">{JSON.stringify(result, null, 2)}</pre>
        </>
      )}
    </section>
  );
}
