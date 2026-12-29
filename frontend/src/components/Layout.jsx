import { useAuth } from "../auth/context";

const TABS = [
  { id: "dashboard", label: "Dashboard" },
  { id: "token", label: "Token Information" },
  { id: "api", label: "Protected API" },
];

export default function Layout({ page, onNavigate, children }) {
  const { signOut } = useAuth();

  return (
    <div className="app-shell">
      <header className="topbar">
        <strong className="brand">Keycloak React SPA</strong>

        <nav aria-label="Main navigation">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={page === tab.id ? "nav-button active" : "nav-button"}
              aria-current={page === tab.id ? "page" : undefined}
              onClick={() => onNavigate(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        <button type="button" className="logout-button" onClick={signOut}>
          Logout
        </button>
      </header>

      <main className="content">{children}</main>
    </div>
  );
}
