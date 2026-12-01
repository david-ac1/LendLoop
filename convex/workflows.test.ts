/// <reference types="vite/client" />
import { convexTest, type TestConvex } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

type T = TestConvex<typeof schema>;

async function seedUser(t: T, subject: string, role: "user" | "admin" = "user") {
  return await t.run(async (ctx) =>
    ctx.db.insert("users", {
      clerkId: subject,
      email: `${subject}@example.com`,
      name: subject,
      role,
      trustedLender: false,
    }),
  );
}

async function seedTool(t: T, ownerSubject: string, name = "Drill") {
  return await t.withIdentity({ subject: ownerSubject }).mutation(api.tools.createTool, {
    name,
    category: "power tools",
    condition: "good",
    description: `${name} for testing`,
  });
}

async function toolAvailable(t: T, toolId: Id<"tools">) {
  const tool = await t.run(async (ctx) => ctx.db.get(toolId));
  if (tool === null) throw new Error("tool not found");
  return tool.available;
}

async function seedLoan(
  t: T,
  args: {
    toolId: Id<"tools">;
    ownerId: Id<"users">;
    borrowerId: Id<"users">;
    endDate: string;
    status: "approved" | "returned";
    lastReminderDateKey?: string;
  },
) {
  return await t.run(async (ctx) =>
    ctx.db.insert("loans", {
      toolId: args.toolId,
      ownerId: args.ownerId,
      borrowerId: args.borrowerId,
      startDate: args.endDate,
      endDate: args.endDate,
      status: args.status,
      ...(args.lastReminderDateKey
        ? { lastReminderDateKey: args.lastReminderDateKey }
        : {}),
    }),
  );
}

const HTTP_TEST_SECRET = "test-webhook-secret";

async function signatureFor(message: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(HTTP_TEST_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(message),
  );
  const hex = Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  return `sha256=${hex}`;
}

async function signedHeaders(
  method: "GET" | "POST",
  path: string,
  timestamp: string,
  body = "",
) {
  const message =
    method === "GET"
      ? `${timestamp}.${method}.${path}`
      : `${timestamp}.${body}`;
  return {
    "X-LendLoop-Timestamp": timestamp,
    "X-LendLoop-Signature": await signatureFor(message),
  };
}

describe("tool ownership vs admin", () => {
  test("a non-owner cannot delete another user's tool", async () => {
    const t = convexTest(schema, modules);
    await seedUser(t, "owner");
    await seedUser(t, "intruder");
    const toolId = await seedTool(t, "owner");

    await expect(
      t.withIdentity({ subject: "intruder" }).mutation(api.tools.deleteTool, { toolId }),
    ).rejects.toThrow(/Forbidden/);

    // the tool survives the rejected attempt
    expect(await t.run(async (ctx) => ctx.db.get(toolId))).not.toBeNull();
  });

  test("a non-owner cannot update another user's tool", async () => {
    const t = convexTest(schema, modules);
    await seedUser(t, "owner");
    await seedUser(t, "intruder");
    const toolId = await seedTool(t, "owner");

    await expect(
      t.withIdentity({ subject: "intruder" }).mutation(api.tools.updateTool, {
        toolId,
        name: "Hijacked",
      }),
    ).rejects.toThrow(/Forbidden/);
  });

  test("an anonymous caller is rejected with Unauthorized", async () => {
    const t = convexTest(schema, modules);
    await expect(
      t.mutation(api.tools.createTool, {
        name: "Ghost",
        category: "garden",
        condition: "new",
        description: "no identity",
      }),
    ).rejects.toThrow(/Unauthorized/);
  });
});

describe("public tool projection", () => {
  test("returns only available tools with the public fields", async () => {
    const t = convexTest(schema, modules);
    const ownerId = await seedUser(t, "owner");
    const visibleToolId = await seedTool(t, "owner", "Public drill");
    await t.run(async (ctx) =>
      ctx.db.insert("tools", {
        ownerId,
        name: "Unavailable saw",
        category: "power tools",
        condition: "good",
        description: "Must not appear in the public list",
        available: false,
      }),
    );

    const tools = await t.query(api.tools.listPublicTools, {});

    expect(tools).toEqual([
      { _id: visibleToolId, name: "Public drill", category: "power tools" },
    ]);
    expect(Object.keys(tools[0] ?? {}).sort()).toEqual([
      "_id",
      "category",
      "name",
    ]);
  });
});

describe("respondToRequest authorization", () => {
  test("the borrower (non-owner) cannot approve the request", async () => {
    const t = convexTest(schema, modules);
    await seedUser(t, "owner");
    await seedUser(t, "borrower");
    const toolId = await seedTool(t, "owner");

    const loanId = await t
      .withIdentity({ subject: "borrower" })
      .mutation(api.loans.requestBorrow, {
        toolId,
        startDate: "2026-01-10",
        endDate: "2026-01-12",
      });

    await expect(
      t
        .withIdentity({ subject: "borrower" })
        .mutation(api.loans.respondToRequest, { loanId, decision: "approved" }),
    ).rejects.toThrow(/Forbidden/);

    // the loan is untouched
    const loan = await t.run(async (ctx) => ctx.db.get(loanId));
    expect(loan?.status).toBe("pending");
  });
});

describe("admin-only operations", () => {
  test("a non-admin cannot list all loans or set trusted lenders", async () => {
    const t = convexTest(schema, modules);
    await seedUser(t, "regular");
    const targetId = await seedUser(t, "target");

    await expect(
      t.withIdentity({ subject: "regular" }).query(api.loans.listAllLoans, {}),
    ).rejects.toThrow(/admin required/);

    await expect(
      t.withIdentity({ subject: "regular" }).mutation(api.users.setTrustedLender, {
        userId: targetId,
        trustedLender: true,
      }),
    ).rejects.toThrow(/admin required/);
  });

  test("an admin can list all loans and set trusted lenders", async () => {
    const t = convexTest(schema, modules);
    await seedUser(t, "boss", "admin");
    const targetId = await seedUser(t, "target");

    const loans = await t.withIdentity({ subject: "boss" }).query(api.loans.listAllLoans, {});
    expect(loans).toEqual([]);

    await t.withIdentity({ subject: "boss" }).mutation(api.users.setTrustedLender, {
      userId: targetId,
      trustedLender: true,
    });
    const target = await t.run(async (ctx) => ctx.db.get(targetId));
    expect(target?.trustedLender).toBe(true);
  });
});

describe("borrow lifecycle", () => {
  test("requestBorrow -> approved -> returned flips availability true -> false -> true", async () => {
    const t = convexTest(schema, modules);
    await seedUser(t, "owner");
    await seedUser(t, "borrower");
    const toolId = await seedTool(t, "owner", "Ladder");

    expect(await toolAvailable(t, toolId)).toBe(true);

    const loanId = await t
      .withIdentity({ subject: "borrower" })
      .mutation(api.loans.requestBorrow, {
        toolId,
        startDate: "2026-02-01",
        endDate: "2026-02-03",
      });

    // a pending request does not take the tool offline
    expect(await toolAvailable(t, toolId)).toBe(true);
    expect((await t.run(async (ctx) => ctx.db.get(loanId)))?.status).toBe("pending");

    await t
      .withIdentity({ subject: "owner" })
      .mutation(api.loans.respondToRequest, { loanId, decision: "approved" });

    expect((await t.run(async (ctx) => ctx.db.get(loanId)))?.status).toBe("approved");
    expect(await toolAvailable(t, toolId)).toBe(false);

    await t.withIdentity({ subject: "borrower" }).mutation(api.loans.markReturned, { loanId });

    expect((await t.run(async (ctx) => ctx.db.get(loanId)))?.status).toBe("returned");
    expect(await toolAvailable(t, toolId)).toBe(true);
  });

  test("requestBorrow rejects self-borrowing, bad date order, and double-booking", async () => {
    const t = convexTest(schema, modules);
    await seedUser(t, "owner");
    await seedUser(t, "borrower");
    const toolId = await seedTool(t, "owner");

    await expect(
      t.withIdentity({ subject: "owner" }).mutation(api.loans.requestBorrow, {
        toolId,
        startDate: "2026-03-01",
        endDate: "2026-03-02",
      }),
    ).rejects.toThrow(/own tool/);

    await expect(
      t.withIdentity({ subject: "borrower" }).mutation(api.loans.requestBorrow, {
        toolId,
        startDate: "2026-03-05",
        endDate: "2026-03-01",
      }),
    ).rejects.toThrow(/on or before/);

    const loanId = await t
      .withIdentity({ subject: "borrower" })
      .mutation(api.loans.requestBorrow, { toolId, startDate: "2026-04-01", endDate: "2026-04-03" });
    await t
      .withIdentity({ subject: "owner" })
      .mutation(api.loans.respondToRequest, { loanId, decision: "approved" });

    // a second overlapping request is rejected because the loan is approved
    await expect(
      t.withIdentity({ subject: "borrower" }).mutation(api.loans.requestBorrow, {
        toolId,
        startDate: "2026-04-02",
        endDate: "2026-04-05",
      }),
    ).rejects.toThrow(/already booked/);
  });

  test("markReturned is refused unless the loan is approved", async () => {
    const t = convexTest(schema, modules);
    await seedUser(t, "owner");
    await seedUser(t, "borrower");
    const toolId = await seedTool(t, "owner");

    const loanId = await t
      .withIdentity({ subject: "borrower" })
      .mutation(api.loans.requestBorrow, {
        toolId,
        startDate: "2026-05-01",
        endDate: "2026-05-02",
      });

    await expect(
      t.withIdentity({ subject: "borrower" }).mutation(api.loans.markReturned, { loanId }),
    ).rejects.toThrow(/Invalid transition/);
  });
});

describe("automation event recording", () => {
  test("repeated idempotency keys create only one event", async () => {
    const t = convexTest(schema, modules);
    await seedUser(t, "owner");
    await seedUser(t, "borrower");
    const toolId = await seedTool(t, "owner");
    const loanId = await t
      .withIdentity({ subject: "borrower" })
      .mutation(api.loans.requestBorrow, {
        toolId,
        startDate: "2026-06-01",
        endDate: "2026-06-02",
      });

    const event = {
      loanId,
      eventType: "request_created" as const,
      idempotencyKey: `${loanId}:request_created:pending`,
      summary: "Request notification accepted by n8n.",
    };
    const firstId = await t.mutation(
      internal.notifications.recordAutomationEvent,
      event,
    );
    const secondId = await t.mutation(
      internal.notifications.recordAutomationEvent,
      event,
    );

    expect(secondId).toBe(firstId);
    const storedEvents = await t.run(async (ctx) =>
      ctx.db
        .query("automationEvents")
        .withIndex("by_idempotencyKey", (q) =>
          q.eq("idempotencyKey", event.idempotencyKey),
        )
        .take(10),
    );
    expect(storedEvents).toHaveLength(1);
  });

  test("dispatch is a logged no-op when the n8n webhook URL is unset", async () => {
    const t = convexTest(schema, modules);
    await seedUser(t, "owner");
    await seedUser(t, "borrower");
    const toolId = await seedTool(t, "owner");
    const loanId = await t
      .withIdentity({ subject: "borrower" })
      .mutation(api.loans.requestBorrow, {
        toolId,
        startDate: "2026-07-01",
        endDate: "2026-07-02",
      });

    vi.stubEnv("N8N_REQUEST_WEBHOOK_URL", "");
    try {
      await expect(
        t.action(internal.notifications.dispatchRequestEvent, {
          loanId,
          eventType: "request_created",
          status: "pending",
          startDate: "2026-07-01",
          endDate: "2026-07-02",
        }),
      ).resolves.toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }

    const recorded = await t.run(async (ctx) =>
      ctx.db
        .query("automationEvents")
        .withIndex("by_idempotencyKey", (q) =>
          q.eq("idempotencyKey", `${loanId}:request_created:pending`),
        )
        .unique(),
    );
    expect(recorded?.summary).toMatch(/skipped/);
  });
});

describe("signed overdue reminder HTTP endpoints", () => {
  beforeEach(() => {
    vi.stubEnv("WEBHOOK_HMAC_SECRET", HTTP_TEST_SECRET);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const authenticatedRoutes = [
    {
      path: "/api/loans/overdue",
      method: "GET" as const,
    },
    {
      path: "/api/loans/record-reminder",
      method: "POST" as const,
      body: JSON.stringify({
        loanId: "invalid-for-authentication-test",
        dateKey: "2026-01-01",
      }),
    },
  ];

  test.each(authenticatedRoutes)(
    "$method $path rejects an invalid HMAC signature",
    async ({ path, method, body }) => {
      const t = convexTest(schema, modules);
      const timestamp = Math.floor(Date.now() / 1000).toString();
      const headers = await signedHeaders(method, path, timestamp, body);

      const response = await t.fetch(path, {
        method,
        headers: {
          ...headers,
          "X-LendLoop-Signature": `sha256=${"0".repeat(64)}`,
        },
        ...(body === undefined ? {} : { body }),
      });

      expect(response.status).toBe(401);
    },
  );

  test.each(authenticatedRoutes)(
    "$method $path rejects a correctly signed but stale request",
    async ({ path, method, body }) => {
      const t = convexTest(schema, modules);
      const timestamp = (Math.floor(Date.now() / 1000) - 301).toString();
      const headers = await signedHeaders(method, path, timestamp, body);

      const response = await t.fetch(path, {
        method,
        headers,
        ...(body === undefined ? {} : { body }),
      });

      expect(response.status).toBe(401);
    },
  );

  test("GET returns only overdue approved loans not yet reminded today", async () => {
    const t = convexTest(schema, modules);
    const ownerId = await seedUser(t, "reminder-owner");
    const borrowerId = await seedUser(t, "reminder-borrower");
    const toolId = await seedTool(t, "reminder-owner", "Community Drill");
    const dateKey = new Date().toISOString().slice(0, 10);
    const yesterday = new Date(`${dateKey}T00:00:00.000Z`);
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    const overdueDate = yesterday.toISOString().slice(0, 10);
    const tomorrow = new Date(`${dateKey}T00:00:00.000Z`);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);

    const overdueLoanId = await seedLoan(t, {
      toolId,
      ownerId,
      borrowerId,
      endDate: overdueDate,
      status: "approved",
    });
    await seedLoan(t, {
      toolId,
      ownerId,
      borrowerId,
      endDate: tomorrow.toISOString().slice(0, 10),
      status: "approved",
    });
    await seedLoan(t, {
      toolId,
      ownerId,
      borrowerId,
      endDate: overdueDate,
      status: "returned",
    });
    await seedLoan(t, {
      toolId,
      ownerId,
      borrowerId,
      endDate: overdueDate,
      status: "approved",
      lastReminderDateKey: dateKey,
    });

    const timestamp = Math.floor(Date.now() / 1000).toString();
    const response = await t.fetch("/api/loans/overdue", {
      method: "GET",
      headers: await signedHeaders(
        "GET",
        "/api/loans/overdue",
        timestamp,
      ),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual([
      {
        loanId: overdueLoanId,
        toolName: "Community Drill",
        endDate: overdueDate,
        borrowerName: "reminder-borrower",
        borrowerEmail: "reminder-borrower@example.com",
        dateKey,
      },
    ]);
  });

  test("POST records one event and deduplicates repeated loan/date writes", async () => {
    const t = convexTest(schema, modules);
    const ownerId = await seedUser(t, "writeback-owner");
    const borrowerId = await seedUser(t, "writeback-borrower");
    const toolId = await seedTool(t, "writeback-owner");
    const dateKey = new Date().toISOString().slice(0, 10);
    const yesterday = new Date(`${dateKey}T00:00:00.000Z`);
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    const loanId = await seedLoan(t, {
      toolId,
      ownerId,
      borrowerId,
      endDate: yesterday.toISOString().slice(0, 10),
      status: "approved",
    });
    const body = JSON.stringify({ loanId, dateKey });

    const sendWriteBack = async () => {
      const timestamp = Math.floor(Date.now() / 1000).toString();
      return await t.fetch("/api/loans/record-reminder", {
        method: "POST",
        headers: await signedHeaders(
          "POST",
          "/api/loans/record-reminder",
          timestamp,
          body,
        ),
        body,
      });
    };

    const firstResponse = await sendWriteBack();
    const secondResponse = await sendWriteBack();

    expect(firstResponse.status).toBe(200);
    await expect(firstResponse.json()).resolves.toEqual({
      ok: true,
      deduplicated: false,
    });
    expect(secondResponse.status).toBe(200);
    await expect(secondResponse.json()).resolves.toEqual({
      ok: true,
      deduplicated: true,
    });

    const idempotencyKey = `${loanId}:${dateKey}`;
    const storedEvents = await t.run(async (ctx) =>
      ctx.db
        .query("automationEvents")
        .withIndex("by_idempotencyKey", (q) =>
          q.eq("idempotencyKey", idempotencyKey),
        )
        .take(10),
    );
    const storedLoan = await t.run(async (ctx) => ctx.db.get(loanId));

    expect(storedEvents).toHaveLength(1);
    expect(storedEvents[0]?.eventType).toBe("overdue_reminder");
    expect(storedLoan?.lastReminderDateKey).toBe(dateKey);
    expect(storedLoan?.lastReminderSentAt).toEqual(expect.any(Number));
  });
});
