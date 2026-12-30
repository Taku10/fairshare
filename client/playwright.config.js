import { env } from "node:process";
import { defineConfig } from "@playwright/test";

const port = Number(env.E2E_PORT || 4176);
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./e2e",
  use: { baseURL, trace: "retain-on-failure" },
  webServer: {
    command: `npm run dev -- --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL,
    env: { VITE_API_BASE: "/api" },
  },
});
