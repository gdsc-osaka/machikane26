import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// No ISR/revalidation is used yet; add a shared cache when those features are introduced.
export default defineCloudflareConfig();
