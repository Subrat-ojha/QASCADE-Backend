async function main() {
  if (process.env.LOAD_ENV_FILE !== "false") {
    try {
      process.loadEnvFile(".env.local");
    } catch {
      try { process.loadEnvFile(".env"); } catch { /* Docker or the host injects env directly. */ }
    }
  }
  const { startWorker } = await import("./lib/worker");
  await startWorker();
}

void main().catch((error) => {
  console.error("Worker failed to start:", error);
  process.exit(1);
});
