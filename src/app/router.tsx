import { createBrowserRouter, Navigate, Outlet } from "react-router-dom";
import { FullPageSpinner } from "@/components/FullPageSpinner";
import { AccountPage } from "@/features/account/AccountPage";
import { GymsAdminPage } from "@/features/admin/GymsAdminPage";
import { RequireAuth, RequireGym } from "@/features/auth/guards";
import { LoginPage } from "@/features/auth/LoginPage";
import { ForgotPasswordPage, ResetPasswordPage } from "@/features/auth/PasswordPages";
import { SignupPage } from "@/features/auth/SignupPage";
import { ContentsPage } from "@/features/contents/ContentsPage";
import { DashboardPage } from "@/features/dashboard/DashboardPage";
import { InvitePage } from "@/features/gym/InvitePage";
import { OnboardingPage } from "@/features/gym/OnboardingPage";
import { MediaLibraryPage } from "@/features/media/MediaLibraryPage";
import { PlaylistEditorPage } from "@/features/playlists/PlaylistEditorPage";
import { PlaylistsPage } from "@/features/playlists/PlaylistsPage";
import { ComingSoonPage } from "@/features/roadmap/ComingSoonPage";
import { SchedulesPage } from "@/features/schedules/SchedulesPage";
import { ScreensPage } from "@/features/screens/ScreensPage";
import { GymSettingsPage } from "@/features/settings/GymSettingsPage";
import { useGym } from "@/features/gym/GymProvider";
import { AdminLayout } from "./AdminLayout";
import { AppProviders } from "./providers";
import { RouteError } from "./RouteError";

function RequireRole({ min }: { min: "admin" | "owner" }) {
  const { can } = useGym();
  return can(min) ? <Outlet /> : <Navigate to="/" replace />;
}

function Root() {
  return (
    <AppProviders>
      <Outlet />
    </AppProviders>
  );
}

export const router = createBrowserRouter([
  {
    path: "/",
    element: <Root />,
    errorElement: <RouteError />,
    children: [
      { path: "login", element: <LoginPage /> },
      { path: "cadastro", element: <SignupPage /> },
      { path: "recuperar-senha", element: <ForgotPasswordPage /> },
      { path: "redefinir-senha", element: <ResetPasswordPage /> },
      { path: "convite/:token", element: <InvitePage /> },
      {
        element: <RequireAuth />,
        children: [
          { path: "onboarding", element: <OnboardingPage /> },
          {
            element: <RequireGym />,
            children: [
              {
                element: <AdminLayout />,
                children: [
                  { index: true, element: <DashboardPage /> },
                  { path: "tvs", element: <ScreensPage /> },
                  { path: "conteudos", element: <ContentsPage /> },
                  { path: "midia", element: <MediaLibraryPage /> },
                  { path: "playlists", element: <PlaylistsPage /> },
                  { path: "playlists/:id", element: <PlaylistEditorPage /> },
                  { path: "programacao", element: <SchedulesPage /> },
                  { path: "instagram", element: <ComingSoonPage page="instagram" /> },
                  { path: "publicidade", element: <ComingSoonPage page="publicidade" /> },
                  { path: "relatorios", element: <ComingSoonPage page="relatorios" /> },
                  { path: "conta", element: <AccountPage /> },
                  { path: "admin/academias", element: <GymsAdminPage /> },
                  {
                    element: <RequireRole min="admin" />,
                    children: [{ path: "configuracoes", element: <GymSettingsPage /> }],
                  },
                ],
              },
            ],
          },
        ],
      },
      { path: "*", element: <Navigate to="/" replace /> },
    ],
  },
]);

export { FullPageSpinner };
