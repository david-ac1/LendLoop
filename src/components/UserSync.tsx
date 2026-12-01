"use client";

import { useConvexAuth, useMutation, useQuery } from "convex/react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { api } from "../../convex/_generated/api";
import type { Doc } from "../../convex/_generated/dataModel";
import { getErrorMessage } from "./ui";

export type CurrentUser = Doc<"users">;

type CurrentUserState = {
  /** `undefined` while the first query is in flight, `null` when not yet provisioned. */
  user: CurrentUser | null | undefined;
  isLoading: boolean;
  syncError: string | null;
  retrySync: () => void;
};

const CurrentUserContext = createContext<CurrentUserState | null>(null);

/**
 * Syncs the signed-in Clerk identity into Convex exactly once per session and
 * exposes the resulting `users` record to the workspace.
 *
 * The `users.store` mutation is fired from an effect guarded by a ref so React
 * re-renders (Strict Mode, token refreshes) never re-trigger it in a loop.
 */
export function CurrentUserProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useConvexAuth();
  const storeUser = useMutation(api.users.store);
  const me = useQuery(api.users.me);

  const attemptedRef = useRef(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!isAuthenticated) {
      attemptedRef.current = false;
      return;
    }
    if (attemptedRef.current) return;
    attemptedRef.current = true;

    let cancelled = false;
    storeUser({})
      .then(() => {
        if (!cancelled) setSyncError(null);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        // Allow a manual retry without risking an automatic loop.
        attemptedRef.current = false;
        setSyncError(getErrorMessage(error));
      });

    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, storeUser, attempt]);

  const retrySync = useCallback(() => {
    attemptedRef.current = false;
    setSyncError(null);
    setAttempt((n) => n + 1);
  }, []);

  const value: CurrentUserState = {
    user: me,
    isLoading: me === undefined,
    syncError,
    retrySync,
  };

  return <CurrentUserContext.Provider value={value}>{children}</CurrentUserContext.Provider>;
}

export function useCurrentUser(): CurrentUserState {
  const context = useContext(CurrentUserContext);
  if (context === null) {
    throw new Error("useCurrentUser must be used within a CurrentUserProvider");
  }
  return context;
}
