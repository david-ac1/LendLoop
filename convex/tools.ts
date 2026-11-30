import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireUser } from "./lib/auth";

const categoryValidator = v.union(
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
      .filter((q) => q.eq(q.field("available"), true))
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
