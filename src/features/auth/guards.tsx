import { Navigate, Outlet, useLocation } from "react-router-dom";
import { FullPageSpinner } from "@/components/FullPageSpinner";
import { useGym } from "../gym/GymProvider";
import { pendingInvite } from "../gym/InvitePage";
import { useAuth } from "./AuthProvider";

export function RequireAuth() {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <FullPageSpinner />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <Outlet />;
}

/** Garante que existe uma academia selecionada; senão, vai para o onboarding. */
export function RequireGym() {
  const { gym, loading } = useGym();
  const { profile } = useAuth();
  const location = useLocation();
  if (loading) return <FullPageSpinner />;
  if (!gym) {
    if (profile?.is_super_admin && location.pathname.startsWith("/admin")) return <Outlet />;
    const invite = pendingInvite();
    if (invite) return <Navigate to={`/convite/${invite}`} replace />;
    return <Navigate to="/onboarding" replace />;
  }
  return <Outlet />;
}
