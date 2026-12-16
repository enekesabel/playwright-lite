import "../server/telemetry-off.ts";
import { createDemoHandler, parseOrigins } from "../server/handler.ts";
import { liveJev } from "../server/jev.ts";
import { deployedLimiter } from "../server/upstash-limiter.ts";

/**
 * The runtime as a Vercel function, which `vercel.json` routes every path
 * under /api/copilotkit to. `OPENROUTER_API_KEY` reaches the live Jev; without
 * it only suggested prompts work. It never runs the local stand-in.
 */
const env = process.env;
const handler = createDemoHandler({
  allowedOrigins: parseOrigins(env.ALLOWED_ORIGINS),
  jev: env.OPENROUTER_API_KEY ? liveJev(env.OPENROUTER_API_KEY) : undefined,
  limiter: deployedLimiter(env),
});

export { handler as GET, handler as OPTIONS, handler as POST };
