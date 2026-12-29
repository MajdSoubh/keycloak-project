import express from "express";
import { createRemoteJWKSet, jwtVerify } from "jose";

const PORT = Number(process.env.PORT ?? 3001);
const KEYCLOAK_URL = process.env.KEYCLOAK_URL ?? "http://localhost:8080";
const REALM = process.env.KEYCLOAK_REALM ?? "training";
const CLIENT_ID = process.env.KEYCLOAK_CLIENT_ID ?? "react-spa";

// The issuer must exactly match the "iss" claim inside tokens. Since the SPA uses
// http://localhost:8080, the backend must use the same hostname (not 127.0.0.1).
const ISSUER = `${KEYCLOAK_URL}/realms/${REALM}`;

// Public keys are fetched from Keycloak's JWKS endpoint and cached/rotated automatically.
const JWKS = createRemoteJWKSet(
  new URL(`${ISSUER}/protocol/openid-connect/certs`)
);

const app = express();
app.disable("x-powered-by");

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.get("/api/protected", async (req, res) => {
  const header = req.get("authorization") ?? "";
  const [scheme, token] = header.split(" ");

  if (scheme?.toLowerCase() !== "bearer" || !token) {
    return res.status(401).json({ error: "missing_bearer_token" });
  }

  try {
    // Verifies signature (via JWKS), issuer, audience, exp and nbf.
    // clockTolerance: 0 means an expired token is rejected immediately.
    const { payload } = await jwtVerify(token, JWKS, {
      issuer: ISSUER,
      audience: CLIENT_ID,
      clockTolerance: 0,
    });

    return res.json({
      message: "Access token is valid",
      user: {
        sub: payload.sub,
        preferred_username: payload.preferred_username,
        email: payload.email,
      },
      token: {
        iat: payload.iat,
        exp: payload.exp,
        azp: payload.azp,
        aud: payload.aud,
      },
    });
  } catch (error) {
    // Return only the verification error code - never the token or full error details.
    const reason = error?.code ?? "invalid_token";
    return res.status(401).json({ error: "invalid_token", reason });
  }
});

app.listen(PORT, "127.0.0.1", () => {
  console.log(`Backend listening on http://127.0.0.1:${PORT}`);
  console.log(
    `Validating tokens from issuer ${ISSUER} with audience ${CLIENT_ID}`
  );
});
