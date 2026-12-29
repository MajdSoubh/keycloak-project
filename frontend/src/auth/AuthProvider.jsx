import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import keycloak, {
  ensureFreshToken,
  initKeycloak,
  login,
  logout,
} from "./keycloak";
import { AuthContext } from "./context";

const SESSION_LOST_MESSAGE =
  "Your session has expired or could not be renewed. Please log in again.";

export function AuthProvider({ children }) {
  // 'loading' | 'authenticated' | 'unauthenticated'
  const [status, setStatus] = useState("loading");
  const [notice, setNotice] = useState("");

  const handleSessionLost = useCallback(() => {
    setNotice(SESSION_LOST_MESSAGE);
    setStatus("unauthenticated");
  }, []);

  // Callbacks registered on the Keycloak instance always reach the latest handler.
  const sessionLostRef = useRef(handleSessionLost);
  useEffect(() => {
    sessionLostRef.current = handleSessionLost;
  }, [handleSessionLost]);

  /**
   * Renews the access token if 30 seconds or fewer remain.
   * Returns true when the session is (still) usable, false when it was lost.
   */
  const refreshAccessToken = useCallback(async () => {
    try {
      await ensureFreshToken(30);
      return true;
    } catch {
      // Deliberately do not log the error: security requirement - no token
      // values or token responses in console/application logs.
      sessionLostRef.current();
      return false;
    }
  }, []);

  // 1) Initialize Keycloak once on startup (also handles the redirect callback).
  useEffect(() => {
    let cancelled = false;

    keycloak.onTokenExpired = () => {
      // Safety net. Normally the periodic check below renews the token about
      // 30 seconds before it expires, so this should rarely run.
      void refreshAccessToken();
    };

    initKeycloak()
      .then((authenticated) => {
        if (cancelled) return;
        setStatus(authenticated ? "authenticated" : "unauthenticated");
      })
      .catch(() => {
        if (cancelled) return;
        setNotice(
          "Sign-in failed or Keycloak is unreachable. Please try again."
        );
        setStatus("unauthenticated");
      });

    return () => {
      cancelled = true;
    };
  }, [refreshAccessToken]);

  // 2) While authenticated, check every 5 seconds. updateToken(30) only talks
  //    to Keycloak once the access token has 30 seconds or fewer remaining.
  useEffect(() => {
    if (status !== "authenticated") {
      return undefined;
    }
    const timer = window.setInterval(() => {
      void refreshAccessToken();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [status, refreshAccessToken]);

  const signIn = useCallback(() => {
    setNotice("");
    login().catch(() => {
      setNotice("Unable to reach Keycloak. Is the Docker container running?");
    });
  }, []);

  const signOut = useCallback(() => {
    // On success the browser navigates to Keycloak and then back to APP_URL,
    // which discards all in-memory tokens.
    logout().catch(() => {
      setNotice(
        "Logout could not reach Keycloak. Reload the page to clear the local session."
      );
      setStatus("unauthenticated");
    });
  }, []);

  const value = useMemo(
    () => ({ status, notice, signIn, signOut, refreshAccessToken }),
    [status, notice, signIn, signOut, refreshAccessToken]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
