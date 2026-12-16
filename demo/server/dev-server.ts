import "./telemetry-off.ts";
import { createServer } from "node:http";
import { createDemoHandler } from "./handler.ts";
import { standInJev } from "./jev-stand-in.ts";
import { liveJev } from "./jev.ts";
import { memoryLimiter } from "./limiter.ts";
import { nodeListener } from "./node-adapter.ts";

/**
 * The runtime on a local port. `JEV_STAND_IN=1` answers decisions with the
 * local stand-in; otherwise `OPENROUTER_API_KEY` reaches the live Jev; with
 * neither, the live agent is off and only suggested prompts work.
 */
const env = process.env;
const port = Number(env.PORT ?? 4181);
const allowedOrigins = (env.ALLOWED_ORIGINS ?? "http://localhost:5181")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
const standIn = env.JEV_STAND_IN === "1";
const apiKey = env.OPENROUTER_API_KEY;
const jev = standIn ? standInJev : apiKey ? liveJev(apiKey) : undefined;

const handler = createDemoHandler({
  allowedOrigins,
  jev,
  limiter: memoryLimiter({ limit: 120, windowMs: 60 * 60 * 1000 }),
});

createServer(nodeListener(handler)).listen(port, () => {
  const mode = standIn ? "local stand-in" : jev ? "live" : "off";
  console.log(
    `Demo runtime on http://localhost:${port}/api/copilotkit (Jev: ${mode}; origins: ${allowedOrigins.join(", ")})`
  );
});
