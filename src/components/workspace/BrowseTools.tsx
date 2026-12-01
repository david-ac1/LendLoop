"use client";

import { useMutation, useQuery } from "convex/react";
import { useState, type FormEvent } from "react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import {
  AvailabilityBadge,
  Button,
  CATEGORIES,
  type Category,
  EmptyState,
  ErrorNote,
  Field,
  getErrorMessage,
  Loading,
  Section,
  TextInput,
  TrustedBadge,
} from "../ui";

type Filter = "all" | Category;

type ToolListItem = {
  _id: Id<"tools">;
  ownerId: Id<"users">;
  name: string;
  category: Category;
  condition: string;
  description: string;
  available: boolean;
  ownerTrustedLender: boolean;
};

export default function BrowseTools({ currentUserId }: { currentUserId: Id<"users"> }) {
  const [filter, setFilter] = useState<Filter>("all");
  const tools = useQuery(api.tools.listAllTools, filter === "all" ? {} : { category: filter });

  return (
    <Section
      title="Browse Tools"
      description="Request a borrow for a date range. Your own listings aren’t borrowable."
    >
      <div className="flex flex-wrap gap-1">
        <FilterButton active={filter === "all"} onClick={() => setFilter("all")}>
          All
        </FilterButton>
        {CATEGORIES.map((category) => (
          <FilterButton
            key={category}
            active={filter === category}
            onClick={() => setFilter(category)}
          >
            {category}
          </FilterButton>
        ))}
      </div>

      {tools === undefined ? (
        <Loading />
      ) : tools.length === 0 ? (
        <EmptyState>No tools match this category.</EmptyState>
      ) : (
        <ul className="flex flex-col gap-3">
          {tools.map((tool) => (
            <ToolRow key={tool._id} tool={tool} currentUserId={currentUserId} />
          ))}
        </ul>
      )}
    </Section>
  );
}

function FilterButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-md border px-3 py-1 text-sm capitalize transition-colors ${
        active
          ? "border-accent bg-accent text-accent-fg"
          : "border-border bg-surface text-muted hover:bg-accent-soft hover:text-text"
      }`}
    >
      {children}
    </button>
  );
}

function ToolRow({ tool, currentUserId }: { tool: ToolListItem; currentUserId: Id<"users"> }) {
  const isOwn = tool.ownerId === currentUserId;

  return (
    <li className="flex flex-col gap-3 border border-border bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-text">{tool.name}</h3>
            <span className="text-xs uppercase tracking-wide text-muted">{tool.category}</span>
            {tool.ownerTrustedLender ? <TrustedBadge /> : null}
          </div>
          {tool.description ? <p className="text-sm text-muted">{tool.description}</p> : null}
          <p className="text-xs text-muted">Condition: {tool.condition}</p>
        </div>
        <AvailabilityBadge available={tool.available} />
      </div>

      {isOwn ? (
        <p className="text-xs text-muted">This is your listing.</p>
      ) : (
        <BorrowForm toolId={tool._id} />
      )}
    </li>
  );
}

function BorrowForm({ toolId }: { toolId: Id<"tools"> }) {
  const requestBorrow = useMutation(api.loans.requestBorrow);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await requestBorrow({ toolId, startDate, endDate });
      setStartDate("");
      setEndDate("");
      setSent(true);
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3 border-t border-border pt-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-40">
          <Field label="Start date">
            <TextInput
              type="date"
              required
              value={startDate}
              onChange={(event) => {
                setStartDate(event.target.value);
                setSent(false);
              }}
            />
          </Field>
        </div>
        <div className="w-40">
          <Field label="End date">
            <TextInput
              type="date"
              required
              value={endDate}
              onChange={(event) => {
                setEndDate(event.target.value);
                setSent(false);
              }}
            />
          </Field>
        </div>
        <Button type="submit" disabled={busy || !startDate || !endDate}>
          {busy ? "Requesting…" : "Request borrow"}
        </Button>
      </div>

      {error !== null ? <ErrorNote>{error}</ErrorNote> : null}
      {sent ? <p className="text-sm text-approved-fg">Request sent — awaiting approval.</p> : null}
    </form>
  );
}
