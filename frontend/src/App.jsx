import { useState } from "react";
import { AuthProvider } from "./auth/AuthProvider";
import { useAuth } from "./auth/context";
import LoginPage from "./components/LoginPage";
import Layout from "./components/Layout";
import Dashboard from "./components/Dashboard";
import TokenInfo from "./components/TokenInfo";
import ProtectedApi from "./components/ProtectedApi";
import "./App.css";

function AuthenticatedApp() {
  const [page, setPage] = useState("dashboard"); // 'dashboard' | 'token' | 'api'

  return (
    <Layout page={page} onNavigate={setPage}>
      {page === "dashboard" && <Dashboard />}
      {page === "token" && <TokenInfo />}
      {page === "api" && <ProtectedApi />}
    </Layout>
  );
}

function AppRoutes() {
  const { status } = useAuth();

  if (status === "loading") {
    return <p className="loading">Checking session...</p>;
  }
  if (status === "unauthenticated") {
    return <LoginPage />;
  }
  return <AuthenticatedApp />;
}

export default function App() {
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  );
}
