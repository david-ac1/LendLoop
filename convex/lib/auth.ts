import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/**
 * Server-side auth & RBAC helpers.
 *
 * Every query/mutation/HTTP handler must funnel permission checks through these
 * helpers so no call site improvises its own check. All checks derive identity
 * server-side from `ctx.auth.getUserIdentity()` — never from client arguments.
 */

/** DB-backed context used by all RBAC helpers (queries and mutations). */
export type AuthedCtx = QueryCtx | MutationCtx;

/** A fully-hydrated user document. */
export type UserDoc = Doc<"users">;

/** Loan actions that a caller may attempt, each with its own authorization rule. */
export type LoanAction = "approve" | "decline" | "return" | "cancel";

/**
 * Resolve the authenticated caller to their `users` document.
 *
 * Throws `Unauthorized` when there is no identity on the request or when the
 * identity has not been provisioned into the `users` table.
 */
export async function requireUser(ctx: AuthedCtx): Promise<UserDoc> {
  const identity = await ctx.auth.getUserIdentity();
  if (identity === null) {
    throw new Error("Unauthorized");
  }

  const user = await ctx.db
    .query("users")
    .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.subject))
    .unique();

  if (user === null) {
    throw new Error("Unauthorized: caller is not provisioned as a user");
  }

  return user;
}

/**
 * Resolve the caller and require the `admin` role.
 *
 * Throws `Unauthorized` (via {@link requireUser}) when unauthenticated, or
 * `Forbidden: admin required` when the caller is not an admin.
 */
export async function requireAdmin(ctx: AuthedCtx): Promise<UserDoc> {
  const user = await requireUser(ctx);
  if (user.role !== "admin") {
    throw new Error("Forbidden: admin required");
  }
  return user;
}

/**
 * Require that the caller may manage the given tool.
 *
 * Allowed only for the tool's owner or any admin.
 */
export async function assertCanManageTool(
  ctx: AuthedCtx,
  tool: Doc<"tools">,
): Promise<UserDoc> {
  const user = await requireUser(ctx);
  if (tool.ownerId !== user._id && user.role !== "admin") {
    throw new Error("Forbidden: not the tool owner or admin");
  }
  return user;
}

/**
 * Valid source statuses for each loan action. Enforces the state machine
 * independently of who is asking.
 */
const VALID_TRANSITIONS: Record<LoanAction, ReadonlyArray<Doc<"loans">["status"]>> = {
  approve: ["pending"],
  decline: ["pending"],
  return: ["approved"],
  cancel: ["pending"],
};

/** Human-readable labels for error messages. */
const ACTION_LABELS: Record<LoanAction, string> = {
  approve: "approve this request",
  decline: "decline this request",
  return: "mark this loan returned",
  cancel: "cancel this request",
};

/**
 * Require that the caller may perform `action` on the given loan, honoring both
 * the role boundary and the loan state machine.
 *
 * - `approve` / `decline`: only the loan `ownerId` (or an admin), and only while `pending`.
 * - `return`: the `borrowerId` or `ownerId` (or an admin), and only while `approved`.
 * - `cancel`: the `borrowerId` or `ownerId` (or an admin), and only while `pending`.
 */
export async function assertCanActOnLoanRequest(
  ctx: AuthedCtx,
  loan: Doc<"loans">,
  action: LoanAction,
): Promise<UserDoc> {
  const user = await requireUser(ctx);

  const isOwner = loan.ownerId === user._id;
  const isBorrower = loan.borrowerId === user._id;
  const isAdmin = user.role === "admin";

  const permitted =
    action === "approve" || action === "decline"
      ? isOwner || isAdmin
      : isBorrower || isOwner || isAdmin;

  if (!permitted) {
    throw new Error(`Forbidden: cannot ${ACTION_LABELS[action]}`);
  }

  if (!VALID_TRANSITIONS[action].includes(loan.status)) {
    throw new Error(`Invalid transition: cannot ${ACTION_LABELS[action]} a ${loan.status} loan`);
  }

  return user;
}
