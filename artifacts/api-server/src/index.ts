import { execFile } from "node:child_process";
    import { promisify } from "node:util";
    import app from "./app";
    import { logger } from "./lib/logger";
    import { seedDatabaseIfEmpty } from "./lib/seed";
    import { startBscScannerWorker } from "./lib/bsc-scanner";
    import { startTelegramBotPoller } from "./lib/telegram-bot";

    const execFileAsync = promisify(execFile);

    const rawPort = process.env["PORT"] || "8080";
    const port = Number(rawPort);

    if (Number.isNaN(port) || port <= 0) {
    throw new Error(`Invalid PORT value: "${rawPort}"`);
    }

    async function ensureSchemaPushed() {
    if (!process.env["DATABASE_URL"]) return;
    try {
      logger.info("Syncing PostgreSQL schema via drizzle-kit push --force...");
      await execFileAsync("pnpm", ["--filter", "@workspace/db", "run", "push-force"], {
        timeout: 45000,
        env: process.env,
      });
      logger.info("PostgreSQL schema sync completed");
    } catch (err) {
      logger.warn({ err }, "drizzle-kit push-force finished with warning (continuing startup)");
    }
    }

    // Listen immediately on 0.0.0.0 so Railway/Render/Docker healthchecks pass in <1s
    app.listen(port, "0.0.0.0", (err) => {
    if (err) {
      logger.error({ err }, "Error listening on port");
      process.exit(1);
    }

    logger.info({ port, host: "0.0.0.0" }, "Server listening");

    ensureSchemaPushed()
      .then(() => seedDatabaseIfEmpty())
      .catch((seedErr) => {
        logger.error({ err: seedErr }, "Startup initialization failed");
      })
      .finally(() => {
        startBscScannerWorker();
        startTelegramBotPoller().catch((botErr) => {
          logger.error({ err: botErr }, "Telegram bot poller failed to start");
        });
      });
    });
    