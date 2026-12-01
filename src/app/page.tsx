"use client";

import { useConvexAuth } from "convex/react";
import { CurrentUserProvider } from "@/components/UserSync";
import PublicView from "@/components/PublicView";
import Workspace from "@/components/Workspace";

/**
 * Auth boundary for the app. Signed-out visitors get the read-only public
 * preview; signed-in users get the workspace wrapped in the user-sync provider.
 */
export default function Home() {
  const { isAuthenticated, isLoading } = useConvexAuth();

  if (isLoading) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-1 items-center justify-center px-6 py-24 text-sm text-muted">
        Loading…
      </div>
    );
  }

  if (!isAuthenticated) {
    return <PublicView />;
  }

  return (
    <CurrentUserProvider>
      <Workspace />
    </CurrentUserProvider>
  );
}
