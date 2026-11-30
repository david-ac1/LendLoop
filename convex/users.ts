import { v } from "convex/values";
import { mutation } from "./_generated/server";
import { requireAdmin } from "./lib/auth";

/**
 * Create or sync the caller's `users` record from their Clerk identity.
 *
 * Accepts no `clerkId`, `role`, or `trustedLender` arguments — identity is read
 * server-side and role/trustedLender are fixed on insert so a standard user can
 * never self-assign elevated privileges.
 */
export const store = mutation({
  args: {},
  returns: v.id("users"),
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (identity === null) {
      throw new Error("Unauthorized");
    }

    const email = identity.email ?? "";
    const name = identity.name ?? email;

    const existing = await ctx.db
      .query("users")
      .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.subject))
      .unique();

    if (existing !== null) {
      const patch: { email?: string; name?: string } = {};
      if (existing.email !== email) patch.email = email;
      if (existing.name !== name) patch.name = name;
      if (patch.email !== undefined || patch.name !== undefined) {
        await ctx.db.patch(existing._id, patch);
      }
      return existing._id;
    }

    return await ctx.db.insert("users", {
      clerkId: identity.subject,
      email,
      name,
      role: "user",
      trustedLender: false,
    });
  },
});

/**
 * Admin-only: update a target user's `role` and/or `trustedLender`.
 *
 * This is the only path that may grant `admin` or `trustedLender`.
 */
export const updateUser = mutation({
  args: {
    userId: v.id("users"),
    role: v.optional(v.union(v.literal("user"), v.literal("admin"))),
    trustedLender: v.optional(v.boolean()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAdmin(ctx);

    const patch: { role?: "user" | "admin"; trustedLender?: boolean } = {};
    if (args.role !== undefined) patch.role = args.role;
    if (args.trustedLender !== undefined) patch.trustedLender = args.trustedLender;

    if (patch.role === undefined && patch.trustedLender === undefined) {
      throw new Error("No fields to update");
    }

    const target = await ctx.db.get(args.userId);
    if (target === null) {
      throw new Error("User not found");
    }

    await ctx.db.patch(args.userId, patch);
    return null;
  },
});

/**
 * Admin-only: set the `trustedLender` flag on a target user.
 */
export const setTrustedLender = mutation({
  args: {
    userId: v.id("users"),
    trustedLender: v.boolean(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAdmin(ctx);

    const target = await ctx.db.get(args.userId);
    if (target === null) {
      throw new Error("User not found");
    }

    await ctx.db.patch(args.userId, { trustedLender: args.trustedLender });
    return null;
  },
});
