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
  TrustedBadge,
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

export default function MyRequests() {
  const requests = useQuery(api.loans.listMyRequests);

  return (
    <Section title="My Requests" description="Borrow requests you’ve made, and their current status.">
      {requests === undefined ? (
        <Loading />
      ) : requests.length === 0 ? (
        <EmptyState>You haven’t requested any tools yet.</EmptyState>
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
  const markReturned = useMutation(api.loans.markReturned);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleReturn() {
    setError(null);
    setBusy(true);
    try {
      await markReturned({ loanId: request._id });
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="flex flex-col gap-3 border border-border bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h3 className="font-semibold text-text">
            {request.tool?.name ?? "Removed tool"}
          </h3>
          <p className="text-sm text-muted">
            {request.startDate} → {request.endDate}
          </p>
          <p className="flex items-center gap-2 text-xs text-muted">
            Owner: {request.counterparty?.name ?? "Unknown"}
            {request.counterparty?.trustedLender ? <TrustedBadge /> : null}
          </p>
        </div>
        <StatusPill status={request.status} />
      </div>

      <LatestAutomationActivity loanId={request._id} />

      {request.status === "approved" ? (
        <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3">
          <Button onClick={handleReturn} disabled={busy}>
            {busy ? "Updating…" : "Mark Returned"}
          </Button>
          {error !== null ? <ErrorNote>{error}</ErrorNote> : null}
        </div>
      ) : error !== null ? (
        <ErrorNote>{error}</ErrorNote>
      ) : null}
    </li>
  );
}
