import { v } from "convex/values";
import { internal } from "./_generated/api";
import { env, internalAction, internalMutation } from "./_generated/server";

const eventTypeValidator = v.union(
  v.literal("request_created"),
  v.literal("status_changed"),
  v.literal("overdue_reminder"),
);

const statusValidator = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("declined"),
  v.literal("returned"),
);

const dispatchArgs = {
  loanId: v.id("loans"),
  eventType: eventTypeValidator,
  status: statusValidator,
  startDate: v.string(),
  endDate: v.string(),
};

/** Persist one automation event per loan transition, including dispatch errors. */
export const recordAutomationEvent = internalMutation({
  args: {
    loanId: v.id("loans"),
    eventType: eventTypeValidator,
    idempotencyKey: v.string(),
    summary: v.string(),
  },
  returns: v.id("automationEvents"),
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_idempotencyKey", (q) =>
        q.eq("idempotencyKey", args.idempotencyKey),
      )
      .unique();

    if (existing !== null) {
      return existing._id;
    }

    return await ctx.db.insert("automationEvents", {
      ...args,
      createdAt: Date.now(),
    });
  },
});

/** Send a minimized, timestamped payload authenticated with HMAC-SHA256. */
export const dispatchRequestEvent = internalAction({
  args: dispatchArgs,
  returns: v.null(),
  handler: async (ctx, args) => {
    const idempotencyKey = `${args.loanId}:${args.eventType}:${args.status}`;
    const webhookUrl = env.N8N_REQUEST_WEBHOOK_URL;
    const secret = env.WEBHOOK_HMAC_SECRET;
    let summary: string;

    if (!webhookUrl) {
      summary = "Webhook dispatch skipped: N8N_REQUEST_WEBHOOK_URL is not configured.";
    } else if (!secret) {
      summary = "Webhook dispatch failed: WEBHOOK_HMAC_SECRET is not configured.";
    } else {
      const payload = {
        loanId: args.loanId,
        eventType: args.eventType,
        status: args.status,
        startDate: args.startDate,
        endDate: args.endDate,
      };
      const rawBody = JSON.stringify(payload);
      const timestamp = Math.floor(Date.now() / 1000).toString();
      const key = await crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(secret),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"],
      );
      const signatureBytes = await crypto.subtle.sign(
        "HMAC",
        key,
        new TextEncoder().encode(`${timestamp}.${rawBody}`),
      );
      const signature = Array.from(new Uint8Array(signatureBytes))
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");

      try {
        const response = await fetch(webhookUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-LendLoop-Timestamp": timestamp,
            "X-LendLoop-Signature": `sha256=${signature}`,
          },
          body: rawBody,
        });
        summary = response.ok
          ? "Request notification accepted by n8n."
          : `Request notification rejected by n8n (HTTP ${response.status}).`;
      } catch {
        summary = "Request notification failed before n8n acknowledged it.";
      }
    }

    await ctx.runMutation(internal.notifications.recordAutomationEvent, {
      loanId: args.loanId,
      eventType: args.eventType,
      idempotencyKey,
      summary,
    });

    return null;
  },
});
