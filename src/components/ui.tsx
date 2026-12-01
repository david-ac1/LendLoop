import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from "react";
import type { Doc } from "../../convex/_generated/dataModel";

export type LoanStatus = Doc<"loans">["status"];

/** Tool categories, mirrored from the Convex `categoryValidator`. */
export const CATEGORIES = ["power tools", "garden", "kitchen", "camping", "other"] as const;

export type Category = (typeof CATEGORIES)[number];

/** Turn a thrown value into a readable message for the UI. */
export function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) {
    // Convex prefixes server errors with routing metadata; keep just the cause.
    const unwrapped = error.message.match(/Uncaught Error:\s*([\s\S]*)$/);
    if (unwrapped) return unwrapped[1].trim();
    return error.message;
  }
  return String(error);
}

const BUTTON_BASE =
  "inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-bg";

const BUTTON_VARIANTS = {
  primary: "bg-accent text-accent-fg hover:opacity-90",
  secondary: "border border-border bg-surface text-text hover:bg-accent-soft",
  danger: "border border-danger-border bg-surface text-danger-fg hover:bg-danger-bg",
} as const;

export function Button({
  variant = "primary",
  type = "button",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof BUTTON_VARIANTS }) {
  return (
    <button type={type} className={`${BUTTON_BASE} ${BUTTON_VARIANTS[variant]} ${className}`} {...props} />
  );
}

const CONTROL_CLASS =
  "w-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm text-text placeholder:text-muted focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent";

export function TextInput({ className = "", ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`${CONTROL_CLASS} ${className}`} {...props} />;
}

export function TextArea({ className = "", ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={`${CONTROL_CLASS} ${className}`} {...props} />;
}

export function Select({ className = "", ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={`${CONTROL_CLASS} ${className}`} {...props} />;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-medium uppercase tracking-wide text-muted">{label}</span>
      {children}
    </label>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <p
      role="alert"
      className="rounded-md border border-danger-border bg-danger-bg px-3 py-2 text-sm text-danger-fg"
    >
      {children}
    </p>
  );
}

const STATUS_CLASS: Record<LoanStatus, string> = {
  pending: "border-pending-border bg-pending-bg text-pending-fg",
  approved: "border-approved-border bg-approved-bg text-approved-fg",
  declined: "border-declined-border bg-declined-bg text-declined-fg",
  returned: "border-returned-border bg-returned-bg text-returned-fg",
};

const STATUS_LABEL: Record<LoanStatus, string> = {
  pending: "Pending",
  approved: "Approved",
  declined: "Declined",
  returned: "Returned",
};

export function StatusPill({ status }: { status: LoanStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${STATUS_CLASS[status]}`}
    >
      {STATUS_LABEL[status]}
    </span>
  );
}

export function TrustedBadge() {
  return (
    <span className="inline-flex items-center rounded-full border border-approved-border bg-approved-bg px-2 py-0.5 text-xs font-medium text-approved-fg">
      Trusted Lender
    </span>
  );
}

export function AvailabilityBadge({ available }: { available: boolean }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${
        available
          ? "border-approved-border bg-approved-bg text-approved-fg"
          : "border-border bg-returned-bg text-muted"
      }`}
    >
      {available ? "Available" : "Unavailable"}
    </span>
  );
}

export function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4">
      <header className="flex flex-col gap-0.5 border-b border-border pb-3">
        <h2 className="text-base font-semibold tracking-tight text-text">{title}</h2>
        {description ? <p className="text-sm text-muted">{description}</p> : null}
      </header>
      {children}
    </section>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-md border border-dashed border-border px-3 py-6 text-center text-sm text-muted">
      {children}
    </p>
  );
}

export function Loading({ label = "Loading…" }: { label?: string }) {
  return <p className="text-sm text-muted">{label}</p>;
}
