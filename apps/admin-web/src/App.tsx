import { HashRouter, Navigate, Route, Routes } from "react-router-dom";

import { AuthProvider } from "./auth";
import { AdminLayout } from "./layout/AdminLayout";
import { DealCasesPage } from "./routes/DealCasesPage";
import { ChatsPage } from "./routes/ChatsPage";
import { ContentModerationPage } from "./routes/ContentModerationPage";
import { DashboardPage } from "./routes/DashboardPage";
import { IdentityPage } from "./routes/IdentityPage";
import { JobsPage } from "./routes/JobsPage";
import { ListingsPage } from "./routes/ListingsPage";
import { LoginPage } from "./routes/LoginPage";
import { ReportsPage } from "./routes/ReportsPage";
import { SchoolCatalogPage } from "./routes/SchoolCatalogPage";
import { SettingsPage } from "./routes/SettingsPage";
import { UsersPage } from "./routes/UsersPage";
import { UserDetailPage } from "./routes/UserDetailPage";

export function App() {
  return (
    <AuthProvider>
      <HashRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route element={<AdminLayout />}>
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/moderation/content" element={<ContentModerationPage />} />
            <Route path="/moderation/identity" element={<IdentityPage />} />
            <Route path="/moderation/reports" element={<ReportsPage />} />
            <Route path="/users" element={<UsersPage />} />
            <Route path="/users/:id" element={<UserDetailPage />} />
            <Route path="/listings" element={<ListingsPage />} />
            <Route path="/chats" element={<ChatsPage />} />
            <Route path="/deal-cases" element={<DealCasesPage />} />
            <Route path="/schools" element={<SchoolCatalogPage />} />
            <Route path="/school" element={<Navigate to="/schools" replace />} />
            <Route path="/operations/jobs" element={<JobsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Route>
        </Routes>
      </HashRouter>
    </AuthProvider>
  );
}
