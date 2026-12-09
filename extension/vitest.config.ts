import { defineConfig } from "vitest/config";

// Testes da extensão Vertal Chat (rodam com: npx vitest run --config extension/vitest.config.ts).
export default defineConfig({
  root: __dirname,
  test: {
    globals: true,
    environment: "jsdom",
    include: ["tests/**/*.test.ts"],
  },
});
