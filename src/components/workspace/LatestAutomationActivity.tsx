"use client";

import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";

const EVENT_LABEL = {
  request_created: "Request created",
  status_changed: "Status updated",
  overdue_reminder: "Overdue reminder",
} as const;

export default function LatestAutomationActivity({
  loanId,
}: {
  loanId: Id<"loans">;
}) {
  const events = useQuery(api.loans.eventsForLoan, { loanId });
  const latest = events?.[0];

  if (!latest) {
    return null;
  }

  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3 text-xs">
      <span className="rounded-full border border-accent/40 bg-accent-soft px-2 py-0.5 font-medium text-text">
        Automation · {EVENT_LABEL[latest.eventType]}
      </span>
      <time className="text-muted" dateTime={new Date(latest.createdAt).toISOString()}>
        {new Date(latest.createdAt).toLocaleString()}
      </time>
      <span className="text-muted">{latest.summary}</span>
    </div>
  );
}
