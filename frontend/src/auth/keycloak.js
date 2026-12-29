import Keycloak from "keycloak-js";

// Always use a trailing slash so the value matches the configured redirect URI
// http://localhost:5173/* exactly.
export const APP_URL = `${window.location.origin}/`;

// Renew the access token when this many seconds or fewer remain.
export const MIN_VALIDITY_SECONDS = 30;

const keycloak = new Keycloak({
  url: import.meta.env.VITE_KEYCLOAK_URL || "http://localhost:8080",
  realm: import.meta.env.VITE_KEYCLOAK_REALM || "training",
  clientId: import.meta.env.VITE_KEYCLOAK_CLIENT_ID || "react-spa",
});

let initPromise = null;
let refreshPromise = null;

/**
 * Initializes the single Keycloak instance exactly once.
 * React StrictMode runs effects twice in development, so the promise is cached
 * (keycloak-js throws if init() is called twice on the same instance).
 */
export function initKeycloak() {
  if (!initPromise) {
    initPromise = keycloak.init({
      flow: "standard", // OAuth 2.0 Authorization Code flow
      pkceMethod: "S256", // PKCE with S256
      // Do not rely on a hidden iframe to poll the Keycloak session (blocked by
      // modern browsers' third-party cookie rules and noisy in local dev).
      checkLoginIframe: false,
      // Never write Keycloak internals (including tokens) to the browser console.
      enableLogging: false,
    });
  }
  return initPromise;
}

/** Redirects the browser to the Keycloak login page. */
export function login() {
  return keycloak.login({ redirectUri: APP_URL });
}

/** Ends the Keycloak SSO session and returns to the application. */
export function logout() {
  return keycloak.logout({ redirectUri: APP_URL });
}

/**
 * Checks the access token before it is used and renews it with the refresh
 * token when 30 seconds or fewer remain.
 *
 * - keycloak.updateToken(30) resolves `false` when the token is still valid for
 *   more than 30 seconds, and `true` after a successful refresh.
 * - It rejects when the refresh token is missing, expired, revoked, or the
 *   request fails - the caller must then treat the user as unauthenticated.
 * - Concurrent callers share one in-flight refresh, so a burst of API calls
 *   (or the background timer + a click) never triggers parallel refreshes.
 */
export function ensureFreshToken(minValidity = MIN_VALIDITY_SECONDS) {
  if (!keycloak.authenticated) {
    return Promise.reject(new Error("Not authenticated"));
  }

  if (!refreshPromise) {
    refreshPromise = keycloak.updateToken(minValidity).finally(() => {
      refreshPromise = null;
    });
  }

  return refreshPromise;
}

export default keycloak;
