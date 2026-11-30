# LendLoop — Technical & Security Specification

## Overview
Neighborhood tool-lending board with automated workflows built with **Next.js (App Router)**, **TypeScript**, **Clerk**, **Convex**, and **n8n**.
- **Brand:** LendLoop
- **Tagline:** *"Borrow what you need. Lend what you don’t."*

---

## Core Data Model (Convex)

### `users`
Synced/provisioned from Clerk identity; role is never self-assigned by client input.
- `clerkId`: `string` (unique Clerk subject ID, indexed)
- `email`: `string` (indexed)
- `name`: `string`
- `role`: `"user" | "admin"` (default: `"user"`)
- `trustedLender`: `boolean` (default: `false`)

### `tools`
- `ownerId`: `Id<"users">` (indexed)
- `name`: `string`
- `category`: `"power tools" | "garden" | "kitchen" | "camping" | "other"` (indexed)
- `condition`: `string`
- `description`: `string`
- `available`: `boolean`

### `loans`
- `toolId`: `Id<"tools">` (indexed)
- `ownerId`: `Id<"users">` (indexed)
- `borrowerId`: `Id<"users">` (indexed)
- `startDate`: `string` (ISO date `YYYY-MM-DD`)
- `endDate`: `string` (ISO date `YYYY-MM-DD`)
- `status`: `"pending" | "approved" | "declined" | "returned"` (indexed)
- `lastReminderSentAt`: `number | undefined`
- `lastReminderDateKey`: `string | undefined`

### `automationEvents`
Audit/activity log for notifications and overdue reminder write-backs.
- `loanId`: `Id<"loans">` (indexed)
- `eventType`: `"request_created" | "status_changed" | "overdue_reminder"`
- `idempotencyKey`: `string` (indexed — enforces idempotent retries)
- `summary`: `string`
- `createdAt`: `number`

---

## Roles & Authorization Rules (Enforced in Convex)

All RBAC checks must execute inside Convex queries, mutations, and HTTP actions—never solely in React components.

### `user` (Standard Member)
- **Public view (`listPublicTools`):** Unauthenticated visitors see **only** `{ _id, name, category }` for available tools. Never return `ownerId`, borrower details, descriptions, or internal flags in public responses.
- **Listings:** Can create tools (`ownerId` derived server-side from authenticated caller) and edit/delete **only** tools where `tool.ownerId === caller._id`.
- **Borrow requests:** Can create borrow requests for a date range on tools not owned by themselves; can view/manage **only** requests where they are `borrowerId` (e.g., own requests) or `ownerId` (incoming requests on their own tools).
- **Approval & return:** Only `tool.ownerId` may `approve` or `decline` a `pending` request; `ownerId` or `borrowerId` may mark an `approved` loan as `returned` (updating tool availability cleanly).

### `admin`
- Inherits standard `user` capabilities.
- Can **remove/delete any tool listing**.
- Can **view all loans** across the platform.
- Can **mark/unmark any lender as `trustedLender`**.

---

## Integration & Security Contracts (n8n)
- **Request Notification (`Convex -> n8n`):** Triggered when a borrow request is created or changes status. Sends minimal required fields + `HMAC-SHA256` signature and timestamp header; n8n verifies signature and timestamps before notifying.
- **Overdue Reminders (`n8n -> Convex HTTP -> n8n -> Convex HTTP`):** Daily scheduled n8n workflow fetches overdue loans from a protected Convex HTTP endpoint, sends reminders to borrowers, and calls an idempotent write-back endpoint keyed by `${loanId}:${dateKey}` so retries do not create duplicate events or reminders.
- **Reliability & Secrets:** Secrets live strictly in environment variables / n8n credentials (never in source code or exported workflow JSONs). n8n workflows include retry handling and an error workflow so failures are visible.

---

## Non-Goals (Out of Scope for v1)
- Payment processing, deposits, or insurance/escrow billing.
- Native mobile apps (iOS/Android) or real-time chat/messaging threads.
- Multi-tenancy across multiple cities/organizations or complex reputation scoring beyond `trustedLender`.
- Production healthcare/PHI storage (this take-home intentionally models a non-healthcare tool board).