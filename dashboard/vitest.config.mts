import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  // tsconfig keeps JSX for Next.js to compile; tests that render a PDF need it compiled here.
  oxc: { jsx: { runtime: "automatic" } },
  test: { include: ["tests/unit/**/*.test.ts"] },
});
