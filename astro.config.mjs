import { defineConfig } from "astro/config"
import mdx from "@astrojs/mdx"

// User site: served from the root of sharmazenith.github.io.
// The old section lived at /kalam. Keep these in step with SECTION.slug in src/config.ts.
export default defineConfig({
  site: "https://sharmazenith.github.io",
  output: "static",
  server: { port: 3000 },
  integrations: [mdx()],
  // every visible link is fetched as soon as it shows, so a click swaps the middle at once instead of waiting on the network
  prefetch: { prefetchAll: true, defaultStrategy: "viewport" },
  redirects: {
    "/kalam": "/elsewhere",
    "/kalam/[type]": "/elsewhere/[type]",
    "/kalam/[type]/[slug]": "/elsewhere/[type]/[slug]",
  },
})
