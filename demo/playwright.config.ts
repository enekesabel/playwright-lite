import { defineConfig, devices } from "@playwright/test";

const app = "http://localhost:5181";

/**
 * A runtime on `port`. The key is blanked so no test can reach the live Jev,
 * whatever the shell exports.
 */
function runtime(port: number, env: Record<string, string> = {}) {
  return {
    command: "node server/dev-server.ts",
    // The runtime answers 403 to a request without an allowed Origin, which still means it is up.
    url: `http://localhost:${port}/api/copilotkit/info`,
    env: {
      PORT: String(port),
      ALLOWED_ORIGINS: app,
      OPENROUTER_API_KEY: "",
      ...env,
    },
    reuseExistingServer: false,
  };
}

/**
 * The app and its runtime run on different origins, as on GitHub Pages and
 * Vercel, so every test also goes through CORS.
 */
export default defineConfig({
  testDir: "tests",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: "list",
  use: { ...devices["Desktop Chrome"], baseURL: app, headless: true },
  webServer: [
    runtime(4181, { JEV_STAND_IN: "1" }),
    runtime(4182),
    {
      command: "node node_modules/vite/bin/vite.js",
      url: app,
      env: { VITE_RUNTIME_URL: "http://localhost:4181/api/copilotkit" },
      reuseExistingServer: false,
    },
  ],
});
