import { defineApp } from "convex/server";
import { v } from "convex/values";

const app = defineApp({
  env: {
    CLERK_JWT_ISSUER_DOMAIN: v.string(),
    N8N_REQUEST_WEBHOOK_URL: v.optional(v.string()),
    WEBHOOK_HMAC_SECRET: v.optional(v.string()),
  },
});

export default app;
