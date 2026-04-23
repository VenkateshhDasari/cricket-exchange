// Next.js auto-runs this once on server startup (both dev + prod).
// We use it to spin up the live odds engine so the demo stays "alive"
// even without an SSE subscriber attached.

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // Dynamic import so Edge runtime doesn't see Node modules.
  const { startTicker } = await import("./src/lib/oddsTicker");
  startTicker();
  console.log("[instrumentation] odds ticker started");
}
