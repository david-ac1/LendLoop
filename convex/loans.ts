import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { internal } from "./_generated/api";
import schema from "./schema";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import {
  assertCanActOnLoanRequest,
  requireAdmin,
  requireUser,
} from "./lib/auth";
import { categoryValidator } from "./tools";

const statusValidator = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("declined"),
  v.literal("returned"),
);

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

async function scheduleRequestEvent(
  ctx: MutationCtx,
  args: {
    loanId: Id<"loans">;
    eventType: "request_created" | "status_changed";
    status: Doc<"loans">["status"];
    startDate: string;
    endDate: string;
  },
) {
  if (
    typeof process === "undefined" ||
    !process.env.N8N_REQUEST_WEBHOOK_URL
  ) {
    return;
  }

  await ctx.scheduler.runAfter(
    0,
    internal.notifications.dispatchRequestEvent,
    args,
  );
}

/** A loan row joined with its tool and the relevant other party for display. */
type LoanRequestSummary = {
  _id: Id<"loans">;
  status: Doc<"loans">["status"];
  startDate: string;
  endDate: string;
  tool: { _id: Id<"tools">; name: string; category: Doc<"tools">["category"] } | null;
  counterparty: {
    _id: Id<"users">;
    name: string;
    email: string;
    trustedLender: boolean;
  } | null;
};

const loanRequestSummaryValidator = v.object({
  _id: v.id("loans"),
  status: statusValidator,
  startDate: v.string(),
  endDate: v.string(),
  tool: v.union(
    v.object({ _id: v.id("tools"), name: v.string(), category: categoryValidator }),
    v.null(),
  ),
  counterparty: v.union(
    v.object({
      _id: v.id("users"),
      name: v.string(),
      email: v.string(),
      trustedLender: v.boolean(),
    }),
    v.null(),
  ),
});

/**
 * Join each loan with its tool and either the owner or the borrower.
 * `counterparty` is the party the caller is *not*: "owner" for a borrower's
 * own requests, "borrower" for a lender's incoming requests.
 */
async function toRequestSummaries(
  ctx: QueryCtx,
  loans: Doc<"loans">[],
  counterparty: "owner" | "borrower",
): Promise<LoanRequestSummary[]> {
  const summaries: LoanRequestSummary[] = [];

  for (const loan of loans) {
    const tool = await ctx.db.get(loan.toolId);
    const otherId = counterparty === "owner" ? loan.ownerId : loan.borrowerId;
    const other = await ctx.db.get(otherId);

    summaries.push({
      _id: loan._id,
      status: loan.status,
      startDate: loan.startDate,
      endDate: loan.endDate,
      tool: tool
        ? { _id: tool._id, name: tool.name, category: tool.category }
        : null,
      counterparty: other
        ? {
            _id: other._id,
            name: other.name,
            email: other.email,
            trustedLender: other.trustedLender,
          }
        : null,
    });
  }

  return summaries;
}

/**
 * Create a pending borrow request for the authenticated caller.
 *
 * Validates the date range, requires the tool to exist, forbids borrowing your
 * own tool, and rejects requests that overlap an already-approved loan.
 */
export const requestBorrow = mutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.string(),
    endDate: v.string(),
  },
  returns: v.id("loans"),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);

    if (!ISO_DATE.test(args.startDate) || !ISO_DATE.test(args.endDate)) {
      throw new Error("Dates must use YYYY-MM-DD format");
    }
    if (args.startDate > args.endDate) {
      throw new Error("startDate must be on or before endDate");
    }

    const tool = await ctx.db.get(args.toolId);
    if (tool === null) {
      throw new Error("Tool not found");
    }
    if (tool.ownerId === user._id) {
      throw new Error("You cannot borrow your own tool");
    }

    const existing = await ctx.db
      .query("loans")
      .withIndex("by_tool", (q) => q.eq("toolId", args.toolId))
      .take(200);

    const hasConflict = existing.some(
      (loan) =>
        loan.status === "approved" &&
        args.startDate <= loan.endDate &&
        loan.startDate <= args.endDate,
    );
    if (hasConflict) {
      throw new Error("Tool is already booked for the selected dates");
    }

    const loan = {
      toolId: args.toolId,
      ownerId: tool.ownerId,
      borrowerId: user._id,
      startDate: args.startDate,
      endDate: args.endDate,
      status: "pending" as const,
    };
    const loanId = await ctx.db.insert("loans", loan);

    await scheduleRequestEvent(ctx, {
      loanId,
      eventType: "request_created",
      status: loan.status,
      startDate: loan.startDate,
      endDate: loan.endDate,
    });

    return loanId;
  },
});

/**
 * Approve or decline a pending request. Owner (or admin) only; the loan must
 * still be `pending`. Approving takes the tool offline and releases any other
 * conflicting pending requests so a tool is never double-booked.
 */
export const respondToRequest = mutation({
  args: {
    loanId: v.id("loans"),
    decision: v.union(v.literal("approved"), v.literal("declined")),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const loan = await ctx.db.get(args.loanId);
    if (loan === null) {
      throw new Error("Loan not found");
    }

    await assertCanActOnLoanRequest(
      ctx,
      loan,
      args.decision === "approved" ? "approve" : "decline",
    );

    if (args.decision === "declined") {
      await ctx.db.patch(loan._id, { status: "declined" });
      await scheduleRequestEvent(ctx, {
        loanId: loan._id,
        eventType: "status_changed",
        status: "declined",
        startDate: loan.startDate,
        endDate: loan.endDate,
      });
      return null;
    }

    const siblings = await ctx.db
      .query("loans")
      .withIndex("by_tool", (q) => q.eq("toolId", loan.toolId))
      .take(200);

    for (const sibling of siblings) {
      if (sibling._id === loan._id) continue;
      const overlaps =
        loan.startDate <= sibling.endDate && sibling.startDate <= loan.endDate;
      if (!overlaps) continue;

      if (sibling.status === "approved") {
        throw new Error("Tool is already booked for the selected dates");
      }
      if (sibling.status === "pending") {
        await ctx.db.patch(sibling._id, { status: "declined" });
        await scheduleRequestEvent(ctx, {
          loanId: sibling._id,
          eventType: "status_changed",
          status: "declined",
          startDate: sibling.startDate,
          endDate: sibling.endDate,
        });
      }
    }

    await ctx.db.patch(loan._id, { status: "approved" });
    await ctx.db.patch(loan.toolId, { available: false });
    await scheduleRequestEvent(ctx, {
      loanId: loan._id,
      eventType: "status_changed",
      status: "approved",
      startDate: loan.startDate,
      endDate: loan.endDate,
    });
    return null;
  },
});

/**
 * Mark an approved loan as returned. Borrower, owner, or admin only; the tool
 * becomes available again.
 */
export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const loan = await ctx.db.get(args.loanId);
    if (loan === null) {
      throw new Error("Loan not found");
    }

    await assertCanActOnLoanRequest(ctx, loan, "return");

    await ctx.db.patch(loan._id, { status: "returned" });
    await ctx.db.patch(loan.toolId, { available: true });
    await scheduleRequestEvent(ctx, {
      loanId: loan._id,
      eventType: "status_changed",
      status: "returned",
      startDate: loan.startDate,
      endDate: loan.endDate,
    });
    return null;
  },
});

/**
 * Requests the caller created as a borrower, joined with tool + owner info.
 */
export const listMyRequests = query({
  args: {},
  returns: v.array(loanRequestSummaryValidator),
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", user._id))
      .order("desc")
      .take(100);

    return await toRequestSummaries(ctx, loans, "owner");
  },
});

/**
 * Requests on the caller's own tools, joined with tool + borrower info.
 */
export const listIncomingRequests = query({
  args: {},
  returns: v.array(loanRequestSummaryValidator),
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .order("desc")
      .take(100);

    return await toRequestSummaries(ctx, loans, "borrower");
  },
});

/**
 * Admin oversight: every loan on the platform (bounded to 200 rows, newest first).
 */
export const listAllLoans = query({
  args: {},
  returns: v.array(schema.doc("loans")),
  handler: async (ctx) => {
    await requireAdmin(ctx);

    return await ctx.db.query("loans").order("desc").take(200);
  },
});

/**
 * Recorded automation activity for a single loan, newest first.
 *
 * Readable by the loan's borrower, its owner, or an admin — nobody else.
 */
export const eventsForLoan = query({
  args: { loanId: v.id("loans") },
  returns: v.array(
    v.object({
      _id: v.id("automationEvents"),
      eventType: v.union(
        v.literal("request_created"),
        v.literal("status_changed"),
        v.literal("overdue_reminder"),
      ),
      summary: v.string(),
      createdAt: v.number(),
    }),
  ),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);

    const loan = await ctx.db.get(args.loanId);
    if (loan === null) {
      throw new Error("Loan not found");
    }

    const isParty =
      loan.borrowerId === user._id ||
      loan.ownerId === user._id ||
      user.role === "admin";
    if (!isParty) {
      throw new Error("Forbidden: not a party to this loan");
    }

    const events = await ctx.db
      .query("automationEvents")
      .withIndex("by_loan", (q) => q.eq("loanId", args.loanId))
      .order("desc")
      .take(10);

    return events.map((event) => ({
      _id: event._id,
      eventType: event.eventType,
      summary: event.summary,
      createdAt: event.createdAt,
    }));
  },
});

const overdueReminderCandidateValidator = v.object({
  loanId: v.id("loans"),
  toolName: v.string(),
  endDate: v.string(),
  borrowerName: v.string(),
  borrowerEmail: v.string(),
  dateKey: v.string(),
});

/**
 * Return one page of approved, overdue loans that have not been reminded today.
 * The date index bounds the scan and pagination lets the HTTP action fetch all
 * matching rows without an unbounded table read.
 */
export const overdueReminderCandidatesPage = internalQuery({
  args: {
    dateKey: v.string(),
    paginationOpts: paginationOptsValidator,
  },
  returns: v.object({
    page: v.array(overdueReminderCandidateValidator),
    isDone: v.boolean(),
    continueCursor: v.string(),
  }),
  handler: async (ctx, args) => {
    const page = await ctx.db
      .query("loans")
      .withIndex("by_status_and_endDate", (q) =>
        q.eq("status", "approved").lt("endDate", args.dateKey),
      )
      .order("asc")
      .paginate(args.paginationOpts);

    const candidates = [];
    for (const loan of page.page) {
      if (loan.lastReminderDateKey === args.dateKey) continue;

      const tool = await ctx.db.get(loan.toolId);
      const borrower = await ctx.db.get(loan.borrowerId);
      if (tool === null || borrower === null) continue;

      candidates.push({
        loanId: loan._id,
        toolName: tool.name,
        endDate: loan.endDate,
        borrowerName: borrower.name,
        borrowerEmail: borrower.email,
        dateKey: args.dateKey,
      });
    }

    return {
      page: candidates,
      isDone: page.isDone,
      continueCursor: page.continueCursor,
    };
  },
});

/** Atomically record one overdue reminder per loan and UTC date. */
export const recordOverdueReminder = internalMutation({
  args: {
    loanId: v.id("loans"),
    dateKey: v.string(),
  },
  returns: v.object({
    ok: v.boolean(),
    deduplicated: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const idempotencyKey = `${args.loanId}:${args.dateKey}`;
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_idempotencyKey", (q) =>
        q.eq("idempotencyKey", idempotencyKey),
      )
      .unique();

    if (existing !== null) {
      return { ok: true, deduplicated: true };
    }

    const loan = await ctx.db.get(args.loanId);
    if (loan === null) {
      throw new Error("Loan not found");
    }
    if (loan.status !== "approved" || loan.endDate >= args.dateKey) {
      throw new Error("Loan is no longer overdue and approved");
    }

    await ctx.db.insert("automationEvents", {
      loanId: args.loanId,
      eventType: "overdue_reminder",
      idempotencyKey,
      summary: `Overdue reminder sent for ${args.dateKey}.`,
      createdAt: Date.now(),
    });
    await ctx.db.patch(args.loanId, {
      lastReminderSentAt: Date.now(),
      lastReminderDateKey: args.dateKey,
    });

    return { ok: true, deduplicated: false };
  },
});
