import { useAuth } from "../auth/context";

export default function LoginPage() {
  const { notice, signIn } = useAuth();

  return (
    <main className="login-page">
      <section className="card login-card">
        <h1>Keycloak React SPA</h1>
        <p>Sign in with your Keycloak account to continue.</p>

        {notice && (
          <p className="notice" role="alert">
            {notice}
          </p>
        )}

        <button type="button" className="primary" onClick={signIn}>
          Login
        </button>

        <p className="hint">
          You will be redirected to Keycloak. Your password is only ever entered
          on the Keycloak login page, never in this application.
        </p>
      </section>
    </main>
  );
}
