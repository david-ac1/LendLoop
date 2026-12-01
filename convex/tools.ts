import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import schema from "./schema";
import type { Doc } from "./_generated/dataModel";
import { assertCanManageTool, requireUser } from "./lib/auth";

export const categoryValidator = v.union(
  v.literal("power tools"),
  v.literal("garden"),
  v.literal("kitchen"),
  v.literal("camping"),
  v.literal("other"),
);

/**
 * Public, unauthenticated listing of available tools.
 *
 * Returns only `{ _id, name, category }` — never `ownerId`, `description`, or
 * other internal fields — and is bounded to 50 rows.
 */
export const listPublicTools = query({
  args: {},
  returns: v.array(
    v.object({
      _id: v.id("tools"),
      name: v.string(),
      category: categoryValidator,
    }),
  ),
  handler: async (ctx) => {
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_available", (q) => q.eq("available", true))
      .take(50);

    return tools.map((tool) => ({
      _id: tool._id,
      name: tool.name,
      category: tool.category,
    }));
  },
});

/**
 * Create a tool owned by the authenticated caller. `ownerId` is derived
 * server-side and the listing always starts as available.
 */
export const createTool = mutation({
  args: {
    name: v.string(),
    category: categoryValidator,
    condition: v.string(),
    description: v.string(),
  },
  returns: v.id("tools"),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);

    return await ctx.db.insert("tools", {
      ownerId: user._id,
      name: args.name,
      category: args.category,
      condition: args.condition,
      description: args.description,
      available: true,
    });
  },
});

/**
 * Update a tool. Allowed for the owner or an admin (via `assertCanManageTool`).
 */
export const updateTool = mutation({
  args: {
    toolId: v.id("tools"),
    name: v.optional(v.string()),
    category: v.optional(categoryValidator),
    condition: v.optional(v.string()),
    description: v.optional(v.string()),
    available: v.optional(v.boolean()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const tool = await ctx.db.get(args.toolId);
    if (tool === null) {
      throw new Error("Tool not found");
    }

    await assertCanManageTool(ctx, tool);

    const patch: {
      name?: string;
      category?: Doc<"tools">["category"];
      condition?: string;
      description?: string;
      available?: boolean;
    } = {};
    if (args.name !== undefined) patch.name = args.name;
    if (args.category !== undefined) patch.category = args.category;
    if (args.condition !== undefined) patch.condition = args.condition;
    if (args.description !== undefined) patch.description = args.description;
    if (args.available !== undefined) patch.available = args.available;

    if (Object.keys(patch).length === 0) {
      throw new Error("No fields to update");
    }

    await ctx.db.patch(args.toolId, patch);
    return null;
  },
});

/**
 * Delete a tool. Allowed for the owner or an admin — an admin deleting another
 * user's tool is treated as an admin removal action.
 */
export const deleteTool = mutation({
  args: { toolId: v.id("tools") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const tool = await ctx.db.get(args.toolId);
    if (tool === null) {
      throw new Error("Tool not found");
    }

    await assertCanManageTool(ctx, tool);

    await ctx.db.delete(tool._id);
    return null;
  },
});

/**
 * List tools with an optional category filter, enriched with live availability
 * and whether the owner is a `trustedLender`. Authenticated callers only.
 */
export const listAllTools = query({
  args: { category: v.optional(categoryValidator) },
  returns: v.array(
    v.object({
      _id: v.id("tools"),
      ownerId: v.id("users"),
      name: v.string(),
      category: categoryValidator,
      condition: v.string(),
      description: v.string(),
      available: v.boolean(),
      ownerTrustedLender: v.boolean(),
    }),
  ),
  handler: async (ctx, args) => {
    await requireUser(ctx);

    const category = args.category;
    const tools =
      category !== undefined
        ? await ctx.db
            .query("tools")
            .withIndex("by_category", (q) => q.eq("category", category))
            .take(100)
        : await ctx.db.query("tools").take(100);

    return await Promise.all(
      tools.map(async (tool) => {
        const owner = await ctx.db.get(tool.ownerId);
        return {
          _id: tool._id,
          ownerId: tool.ownerId,
          name: tool.name,
          category: tool.category,
          condition: tool.condition,
          description: tool.description,
          available: tool.available,
          ownerTrustedLender: owner?.trustedLender ?? false,
        };
      }),
    );
  },
});

/**
 * List the authenticated caller's own tools using the `by_owner` index.
 */
export const listMyTools = query({
  args: {},
  returns: v.array(schema.doc("tools")),
  handler: async (ctx) => {
    const user = await requireUser(ctx);

    return await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .take(100);
  },
});
