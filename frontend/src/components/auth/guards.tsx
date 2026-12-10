import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { PageLoader } from "@/components/ui/Feedback";
import { useAuthStore } from "@/stores/authStore";

function FullScreenLoader() {
  return <PageLoader className="app-height" />;
}

/** Protected app area. Users holding a temporary password are sent to rotate it first. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { status, user } = useAuthStore();
  const location = useLocation();
  if (status === "loading") return <FullScreenLoader />;
  if (status === "anonymous" || !user) return <Navigate to="/login" replace state={{ from: location }} />;
  if (user.must_change_password) return <Navigate to="/change-password" replace />;
  return <>{children}</>;
}

export function RequirePasswordChange({ children }: { children: ReactNode }) {
  const { status, user } = useAuthStore();
  if (status === "loading") return <FullScreenLoader />;
  if (status === "anonymous" || !user) return <Navigate to="/login" replace />;
  if (!user.must_change_password) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export function GuestOnly({ children }: { children: ReactNode }) {
  const status = useAuthStore((s) => s.status);
  if (status === "loading") return <FullScreenLoader />;
  if (status === "authenticated") return <Navigate to="/" replace />;
  return <>{children}</>;
}
