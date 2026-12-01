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

      <RequestEvents loanId={request._id} />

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

const EVENT_LABEL: Record<string, string> = {
  request_created: "Request created",
  status_changed: "Status changed",
  overdue_reminder: "Overdue reminder",
};

function RequestEvents({ loanId }: { loanId: Id<"loans"> }) {
  const events = useQuery(api.loans.eventsForLoan, { loanId });

  if (events === undefined || events.length === 0) {
    return null;
  }

  return (
    <div className="border-t border-border pt-3">
      <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted">Activity</p>
      <ul className="flex flex-col gap-1">
        {events.map((event) => (
          <li key={event._id} className="flex items-baseline justify-between gap-3 text-xs">
            <span className="text-text">
              <span className="font-medium">{EVENT_LABEL[event.eventType] ?? event.eventType}</span>
              {event.summary ? ` — ${event.summary}` : ""}
            </span>
            <time className="shrink-0 text-muted">
              {new Date(event.createdAt).toISOString().slice(0, 16).replace("T", " ")}
            </time>
          </li>
        ))}
      </ul>
    </div>
  );
}
