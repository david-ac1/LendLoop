"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import {
  Button,
  type Category,
  EmptyState,
  ErrorNote,
  getErrorMessage,
  type LoanStatus,
  Loading,
  Section,
  StatusPill,
} from "../ui";
import LatestAutomationActivity from "./LatestAutomationActivity";

type RequestSummary = {
  _id: Id<"loans">;
  status: LoanStatus;
  startDate: string;
  endDate: string;
  tool: { _id: Id<"tools">; name: string; category: Category } | null;
  counterparty: { _id: Id<"users">; name: string; email: string; trustedLender: boolean } | null;
};

export default function IncomingRequests() {
  const requests = useQuery(api.loans.listIncomingRequests);

  return (
    <Section
      title="Incoming Requests"
      description="Requests on tools you own. Approving takes the tool offline."
    >
      {requests === undefined ? (
        <Loading />
      ) : requests.length === 0 ? (
        <EmptyState>No one has requested your tools yet.</EmptyState>
      ) : (
        <ul className="flex flex-col gap-3">
          {requests.map((request) => (
            <RequestRow key={request._id} request={request} />
          ))}
        </ul>
      )}
    </Section>
  );
}

function RequestRow({ request }: { request: RequestSummary }) {
  const respondToRequest = useMutation(api.loans.respondToRequest);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | "approved" | "declined">(null);

  async function respond(decision: "approved" | "declined") {
    setError(null);
    setBusy(decision);
    try {
      await respondToRequest({ loanId: request._id, decision });
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setBusy(null);
    }
  }

  return (
    <li className="flex flex-col gap-3 border border-border bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h3 className="font-semibold text-text">{request.tool?.name ?? "Removed tool"}</h3>
          <p className="text-sm text-muted">
            {request.startDate} → {request.endDate}
          </p>
          <p className="text-xs text-muted">
            Requested by {request.counterparty?.name ?? "Unknown"}
            {request.counterparty?.email ? ` · ${request.counterparty.email}` : ""}
          </p>
        </div>
        <StatusPill status={request.status} />
      </div>

      <LatestAutomationActivity loanId={request._id} />

      {request.status === "pending" ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
          <Button onClick={() => respond("approved")} disabled={busy !== null}>
            {busy === "approved" ? "Approving…" : "Approve"}
          </Button>
          <Button variant="secondary" onClick={() => respond("declined")} disabled={busy !== null}>
            {busy === "declined" ? "Declining…" : "Decline"}
          </Button>
        </div>
      ) : null}

      {error !== null ? <ErrorNote>{error}</ErrorNote> : null}
    </li>
  );
}
