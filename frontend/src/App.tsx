import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "./auth";
import { AppShell } from "./components/layout/AppShell";
import { Spinner } from "./components/ui/Spinner";
import Login from "./pages/Login";
import Campaigns from "./pages/Campaigns";
import CampaignDetail from "./pages/CampaignDetail";
import LeadDetail from "./pages/LeadDetail";
import Recordings from "./pages/Recordings";
import Settings from "./pages/Settings";

function Shell() {
  const { user, ready } = useAuth();
  const location = useLocation();

  if (!ready) {
    return (
      <div className="flex h-screen items-center justify-center bg-surface-page">
        <Spinner size="lg" />
      </div>
    );
  }
  if (!user) return <Login />;

  // Detail routes share their parent's key so drilling in does not replay the transition.
  const section = "/" + (location.pathname.split("/")[1] || "campaigns");

  return (
    <AppShell pageKey={section} wide={location.pathname === "/leads"}>
      <Routes>
        <Route path="/campaigns" element={<Campaigns />} />
        <Route path="/campaigns/:id" element={<CampaignDetail />} />
        <Route path="/leads/:id" element={<LeadDetail />} />
        <Route path="/leads" element={<Recordings />} />
        {/* The page was called Call History at /recordings; keep old bookmarks working. */}
        <Route path="/recordings" element={<Navigate to="/leads" replace />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/campaigns" replace />} />
      </Routes>
    </AppShell>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Shell />
    </AuthProvider>
  );
}
