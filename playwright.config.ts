import {defineConfig} from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  timeout: 30_000,
  expect: {timeout: 5_000},
  use: {viewport: {width: 1536, height: 1024}},
  reporter: [["list"]]
});
