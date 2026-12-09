import { defineConfig } from "@playwright/test";

// Teste da extensão num Chromium de verdade (a extensão carregada sem empacotar, contra um servidor falso local).
export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  retries: 0,
  workers: 1,
  reporter: [["list"]],
});
