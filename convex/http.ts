import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { env, httpAction } from "./_generated/server";

const OVERDUE_PATH = "/api/loans/overdue";
const RECORD_REMINDER_PATH = "/api/loans/record-reminder";
const SIGNATURE_PREFIX = "sha256=";
const TIMESTAMP_TOLERANCE_SECONDS = 300;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function freshTimestamp(timestamp: string | null): timestamp is string {
  if (timestamp === null || !/^\d{1,12}$/.test(timestamp)) return false;
  const seconds = Number(timestamp);
  return (
    Number.isSafeInteger(seconds) &&
    Math.abs(Math.floor(Date.now() / 1000) - seconds) <=
      TIMESTAMP_TOLERANCE_SECONDS
  );
}

function signatureMatches(
  expected: Uint8Array,
  supplied: string | null,
): boolean {
  if (
    supplied === null ||
    !/^sha256=[0-9a-f]{64}$/i.test(supplied) ||
    expected.length !== 32
  ) {
    return false;
  }

  const suppliedBytes = new Uint8Array(32);
  for (let index = 0; index < suppliedBytes.length; index += 1) {
    const offset = SIGNATURE_PREFIX.length + index * 2;
    suppliedBytes[index] = Number.parseInt(supplied.slice(offset, offset + 2), 16);
  }

  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) {
    difference |= expected[index] ^ suppliedBytes[index];
  }
  return difference === 0;
}

async function verifySignature(
  secret: string,
  timestamp: string,
  signature: string | null,
  message: string,
): Promise<boolean> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(message),
  );
  return signatureMatches(new Uint8Array(digest), signature);
}

function isDateKey(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

const overdueLoans = httpAction(async (ctx, request) => {
  const timestamp = request.headers.get("X-LendLoop-Timestamp");
  const signature = request.headers.get("X-LendLoop-Signature");
  const secret = env.WEBHOOK_HMAC_SECRET;

  if (!secret) {
    return jsonResponse({ error: "Webhook authentication is not configured" }, 503);
  }
  if (!freshTimestamp(timestamp)) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  const authenticated = await verifySignature(
    secret,
    timestamp,
    signature,
    `${timestamp}.GET.${OVERDUE_PATH}`,
  );
  if (!authenticated) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  const dateKey = new Date().toISOString().slice(0, 10);
  const loans = [];
  let cursor: string | null = null;
  let isDone = false;

  while (!isDone) {
    const page: {
      page: {
        loanId: Id<"loans">;
        toolName: string;
        endDate: string;
        borrowerName: string;
        borrowerEmail: string;
        dateKey: string;
      }[];
      isDone: boolean;
      continueCursor: string;
    } = await ctx.runQuery(internal.loans.overdueReminderCandidatesPage, {
      dateKey,
      paginationOpts: { numItems: 100, cursor },
    });

    loans.push(...page.page);
    cursor = page.continueCursor;
    isDone = page.isDone;
  }

  return jsonResponse(loans);
});

const recordOverdueReminder = httpAction(async (ctx, request) => {
  const timestamp = request.headers.get("X-LendLoop-Timestamp");
  const signature = request.headers.get("X-LendLoop-Signature");
  const secret = env.WEBHOOK_HMAC_SECRET;

  if (!secret) {
    return jsonResponse({ error: "Webhook authentication is not configured" }, 503);
  }
  if (!freshTimestamp(timestamp)) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  const rawBody = await request.text();
  const authenticated = await verifySignature(
    secret,
    timestamp,
    signature,
    `${timestamp}.${rawBody}`,
  );
  if (!authenticated) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400);
  }

  if (
    body === null ||
    typeof body !== "object" ||
    !("loanId" in body) ||
    typeof body.loanId !== "string" ||
    !("dateKey" in body) ||
    !isDateKey(body.dateKey)
  ) {
    return jsonResponse({ error: "Expected loanId and dateKey" }, 400);
  }

  try {
    const result = await ctx.runMutation(
      internal.loans.recordOverdueReminder,
      {
        loanId: body.loanId as Id<"loans">,
        dateKey: body.dateKey,
      },
    );
    return jsonResponse(result);
  } catch (error) {
    if (error instanceof Error && error.message.includes("Loan not found")) {
      return jsonResponse({ error: "Loan not found" }, 404);
    }
    if (
      error instanceof Error &&
      error.message.includes("no longer overdue")
    ) {
      return jsonResponse({ error: error.message }, 409);
    }
    return jsonResponse({ error: "Unable to record overdue reminder" }, 500);
  }
});

const http = httpRouter();

http.route({
  path: OVERDUE_PATH,
  method: "GET",
  handler: overdueLoans,
});

http.route({
  path: RECORD_REMINDER_PATH,
  method: "POST",
  handler: recordOverdueReminder,
});

export default http;
