/// <reference types="vite/client" />
import { convexTest, type TestConvex } from "convex-test";
import { describe, expect, test } from "vitest";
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
});
