import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// The app has no ISR/static caching, so no incremental cache or tag cache is configured.
const config = defineCloudflareConfig({});

export default {
  ...config,
  // `npm run build` is the OpenNext Cloudflare build (Cloudflare Workers
  // Builds runs it), so OpenNext must invoke `next build` directly to avoid
  // recursing into `npm run build`.
  buildCommand: "next build",
};
