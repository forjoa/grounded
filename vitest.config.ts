import { defineConfig } from "vitest/config";

// The web app's Playwright specs live in web/e2e and run with `npm run e2e` there.
export default defineConfig({ test: { include: ["test/**/*.test.ts"] } });
