"use client";

import { useState } from "react";
import { useCurrentUser } from "./UserSync";
import { Button, ErrorNote, Loading } from "./ui";
import BrowseTools from "./workspace/BrowseTools";
import MyListings from "./workspace/MyListings";
import MyRequests from "./workspace/MyRequests";
import IncomingRequests from "./workspace/IncomingRequests";
import AdminPanel from "./workspace/AdminPanel";

type TabId = "browse" | "listings" | "requests" | "incoming" | "admin";

const BASE_TABS: { id: TabId; label: string }[] = [
  { id: "browse", label: "Browse Tools" },
  { id: "listings", label: "My Listings" },
  { id: "requests", label: "My Requests" },
  { id: "incoming", label: "Incoming Requests" },
];

/**
 * Signed-in workspace. Reads the provisioned `users` record to gate the Admin
 * tab, then renders the active view.
 */
export default function Workspace() {
  const { user, isLoading, syncError, retrySync } = useCurrentUser();
  const [tab, setTab] = useState<TabId>("browse");

  if (syncError !== null) {
    return (
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-6 py-16">
        <ErrorNote>We couldn’t set up your account: {syncError}</ErrorNote>
        <div>
          <Button variant="secondary" onClick={retrySync}>
            Retry
          </Button>
        </div>
      </main>
    );
  }

  if (isLoading || user === undefined || user === null) {
    return (
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-6 py-16">
        <Loading label="Preparing your account…" />
      </main>
    );
  }

  const tabs =
    user.role === "admin"
      ? [...BASE_TABS, { id: "admin" as TabId, label: "Admin" }]
      : BASE_TABS;

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-8 px-6 py-12">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight text-text">LendLoop</h1>
        <p className="text-sm text-muted">
          {user.name} · <span className="capitalize">{user.role}</span>
          {user.trustedLender ? " · Trusted Lender" : ""}
        </p>
      </header>

      <nav className="flex flex-wrap gap-1 border-b border-border" aria-label="Workspace views">
        {tabs.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              aria-current={active ? "page" : undefined}
              className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors ${
                active
                  ? "border-accent text-text"
                  : "border-transparent text-muted hover:text-text"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      {tab === "browse" ? <BrowseTools currentUserId={user._id} /> : null}
      {tab === "listings" ? <MyListings /> : null}
      {tab === "requests" ? <MyRequests /> : null}
      {tab === "incoming" ? <IncomingRequests /> : null}
      {tab === "admin" && user.role === "admin" ? <AdminPanel /> : null}
    </main>
  );
}
