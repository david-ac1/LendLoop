"use client";

import { useMutation, useQuery } from "convex/react";
import { useState, type FormEvent } from "react";
import { api } from "../../../convex/_generated/api";
import type { Doc } from "../../../convex/_generated/dataModel";
import {
  Button,
  CATEGORIES,
  type Category,
  EmptyState,
  ErrorNote,
  Field,
  getErrorMessage,
  Loading,
  Section,
  Select,
  TextArea,
  TextInput,
} from "../ui";

export default function MyListings() {
  const tools = useQuery(api.tools.listMyTools);

  return (
    <Section title="My Listings" description="Add a tool you’re willing to lend, or manage your existing ones.">
      <CreateToolForm />

      {tools === undefined ? (
        <Loading />
      ) : tools.length === 0 ? (
        <EmptyState>You haven’t listed any tools yet.</EmptyState>
      ) : (
        <ul className="flex flex-col gap-3">
          {tools.map((tool) => (
            <ToolRow key={tool._id} tool={tool} />
          ))}
        </ul>
      )}
    </Section>
  );
}

function CreateToolForm() {
  const createTool = useMutation(api.tools.createTool);
  const [name, setName] = useState("");
  const [category, setCategory] = useState<Category>(CATEGORIES[0]);
  const [condition, setCondition] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await createTool({ name, category, condition, description });
      setName("");
      setCondition("");
      setDescription("");
      setCategory(CATEGORIES[0]);
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3 border border-border bg-surface p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name">
          <TextInput required value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field label="Category">
          <Select
            value={category}
            onChange={(event) => setCategory(event.target.value as Category)}
          >
            {CATEGORIES.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Condition">
          <TextInput
            required
            placeholder="e.g. good, like new"
            value={condition}
            onChange={(event) => setCondition(event.target.value)}
          />
        </Field>
        <Field label="Description">
          <TextInput
            required
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </Field>
      </div>
      {error !== null ? <ErrorNote>{error}</ErrorNote> : null}
      <div>
        <Button type="submit" disabled={busy}>
          {busy ? "Adding…" : "Add tool"}
        </Button>
      </div>
    </form>
  );
}

type Draft = {
  name: string;
  category: Category;
  condition: string;
  description: string;
  available: boolean;
};

function draftFrom(tool: Doc<"tools">): Draft {
  return {
    name: tool.name,
    category: tool.category,
    condition: tool.condition,
    description: tool.description,
    available: tool.available,
  };
}

function ToolRow({ tool }: { tool: Doc<"tools"> }) {
  const updateTool = useMutation(api.tools.updateTool);
  const deleteTool = useMutation(api.tools.deleteTool);

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => draftFrom(tool));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  function startEditing() {
    setDraft(draftFrom(tool));
    setError(null);
    setEditing(true);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await updateTool({ toolId: tool._id, ...draft });
      setEditing(false);
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setError(null);
    setBusy(true);
    try {
      await deleteTool({ toolId: tool._id });
    } catch (caught) {
      setError(getErrorMessage(caught));
      setBusy(false);
      setConfirmDelete(false);
    }
  }

  if (editing) {
    return (
      <li className="flex flex-col gap-3 border border-accent bg-surface p-4">
        <form onSubmit={save} className="flex flex-col gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name">
              <TextInput
                required
                value={draft.name}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              />
            </Field>
            <Field label="Category">
              <Select
                value={draft.category}
                onChange={(event) =>
                  setDraft({ ...draft, category: event.target.value as Category })
                }
              >
                {CATEGORIES.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Condition">
              <TextInput
                required
                value={draft.condition}
                onChange={(event) => setDraft({ ...draft, condition: event.target.value })}
              />
            </Field>
            <Field label="Available">
              <Select
                value={draft.available ? "yes" : "no"}
                onChange={(event) =>
                  setDraft({ ...draft, available: event.target.value === "yes" })
                }
              >
                <option value="yes">Available</option>
                <option value="no">Unavailable</option>
              </Select>
            </Field>
          </div>
          <Field label="Description">
            <TextArea
              required
              rows={2}
              value={draft.description}
              onChange={(event) => setDraft({ ...draft, description: event.target.value })}
            />
          </Field>
          {error !== null ? <ErrorNote>{error}</ErrorNote> : null}
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save"}
            </Button>
            <Button variant="secondary" onClick={() => setEditing(false)} disabled={busy}>
              Cancel
            </Button>
          </div>
        </form>
      </li>
    );
  }

  return (
    <li className="flex flex-col gap-3 border border-border bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-text">{tool.name}</h3>
            <span className="text-xs uppercase tracking-wide text-muted">{tool.category}</span>
            <span
              className={`rounded-full border px-2 py-0.5 text-xs font-medium ${
                tool.available
                  ? "border-approved-border bg-approved-bg text-approved-fg"
                  : "border-border bg-returned-bg text-muted"
              }`}
            >
              {tool.available ? "Available" : "Unavailable"}
            </span>
          </div>
          <p className="text-sm text-muted">{tool.description}</p>
          <p className="text-xs text-muted">Condition: {tool.condition}</p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={startEditing} disabled={busy}>
            Edit
          </Button>
          {confirmDelete ? (
            <>
              <Button variant="danger" onClick={remove} disabled={busy}>
                {busy ? "Removing…" : "Confirm delete"}
              </Button>
              <Button variant="secondary" onClick={() => setConfirmDelete(false)} disabled={busy}>
                Cancel
              </Button>
            </>
          ) : (
            <Button variant="danger" onClick={() => setConfirmDelete(true)} disabled={busy}>
              Delete
            </Button>
          )}
        </div>
      </div>
      {error !== null ? <ErrorNote>{error}</ErrorNote> : null}
    </li>
  );
}
