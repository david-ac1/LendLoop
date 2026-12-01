"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import {
  Button,
  EmptyState,
  ErrorNote,
  getErrorMessage,
  Loading,
  Section,
  StatusPill,
} from "../ui";

/**
 * Admin-only oversight. Mounted exclusively when the current user's
 * `role === "admin"`, so the admin-gated queries below never run for others.
 */
export default function AdminPanel() {
  const loans = useQuery(api.loans.listAllLoans);
  const tools = useQuery(api.tools.listAllTools, {});
  const users = useQuery(api.users.listUsers);

  const userNames = new Map((users ?? []).map((user) => [user._id, user.name]));
  const toolNames = new Map((tools ?? []).map((tool) => [tool._id, tool.name]));

  return (
    <div className="flex flex-col gap-10">
      <Section title="All Loans" description="Every borrow request across the platform.">
        {loans === undefined ? (
          <Loading />
        ) : loans.length === 0 ? (
          <EmptyState>No loans recorded yet.</EmptyState>
        ) : (
          <ul className="divide-y divide-border border-y border-border">
            {loans.map((loan) => (
              <li key={loan._id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="flex flex-col gap-0.5 text-sm">
                  <span className="font-medium text-text">
                    {toolNames.get(loan.toolId) ?? "Removed tool"}
                  </span>
                  <span className="text-xs text-muted">
                    {loan.startDate} → {loan.endDate} · {userNames.get(loan.borrowerId) ?? "Unknown"}{" "}
                    borrowing from {userNames.get(loan.ownerId) ?? "Unknown"}
                  </span>
                </div>
                <StatusPill status={loan.status} />
              </li>
            ))}
          </ul>
        )}
      </Section>

      <AllTools tools={tools} userNames={userNames} />
      <AllUsers users={users} />
    </div>
  );
}

type ToolListItem = {
  _id: Id<"tools">;
  ownerId: Id<"users">;
  name: string;
  category: string;
  available: boolean;
};

function AllTools({
  tools,
  userNames,
}: {
  tools: ToolListItem[] | undefined;
  userNames: Map<Id<"users">, string>;
}) {
  const deleteTool = useMutation(api.tools.deleteTool);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<Id<"tools"> | null>(null);

  async function remove(toolId: Id<"tools">) {
    setError(null);
    setBusyId(toolId);
    try {
      await deleteTool({ toolId });
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Section title="All Tools" description="Remove any listing on the platform.">
      {tools === undefined ? (
        <Loading />
      ) : tools.length === 0 ? (
        <EmptyState>No tools listed.</EmptyState>
      ) : (
        <ul className="divide-y divide-border border-y border-border">
          {tools.map((tool) => (
            <li key={tool._id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="flex flex-col gap-0.5 text-sm">
                <span className="font-medium text-text">{tool.name}</span>
                <span className="text-xs capitalize text-muted">
                  {tool.category} · owned by {userNames.get(tool.ownerId) ?? "Unknown"} ·{" "}
                  {tool.available ? "available" : "unavailable"}
                </span>
              </div>
              <Button
                variant="danger"
                onClick={() => remove(tool._id)}
                disabled={busyId !== null}
              >
                {busyId === tool._id ? "Removing…" : "Remove"}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {error !== null ? <ErrorNote>{error}</ErrorNote> : null}
    </Section>
  );
}

type UserListItem = {
  _id: Id<"users">;
  name: string;
  email: string;
  role: "user" | "admin";
  trustedLender: boolean;
};

function AllUsers({ users }: { users: UserListItem[] | undefined }) {
  const setTrustedLender = useMutation(api.users.setTrustedLender);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<Id<"users"> | null>(null);

  async function toggle(user: UserListItem) {
    setError(null);
    setBusyId(user._id);
    try {
      await setTrustedLender({ userId: user._id, trustedLender: !user.trustedLender });
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Section title="Users" description="Mark or unmark members as trusted lenders.">
      {users === undefined ? (
        <Loading />
      ) : users.length === 0 ? (
        <EmptyState>No users yet.</EmptyState>
      ) : (
        <ul className="divide-y divide-border border-y border-border">
          {users.map((user) => (
            <li key={user._id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="flex flex-col gap-0.5 text-sm">
                <span className="font-medium text-text">
                  {user.name}{" "}
                  <span className="text-xs font-normal capitalize text-muted">
                    ({user.role})
                  </span>
                </span>
                <span className="text-xs text-muted">{user.email}</span>
              </div>
              <Button
                variant={user.trustedLender ? "secondary" : "primary"}
                onClick={() => toggle(user)}
                disabled={busyId !== null}
              >
                {busyId === user._id
                  ? "Saving…"
                  : user.trustedLender
                    ? "Unmark trusted"
                    : "Mark trusted"}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {error !== null ? <ErrorNote>{error}</ErrorNote> : null}
    </Section>
  );
}
