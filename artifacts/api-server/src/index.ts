import app from "./app";
import { logger } from "./lib/logger";
import { seedDatabaseIfEmpty } from "./lib/seed";
import { startBscScannerWorker } from "./lib/bsc-scanner";
import { startTelegramBotPoller } from "./lib/telegram-bot";

const rawPort = process.env["PORT"] || "8080";

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

// Listen immediately so production health checks pass right away
app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");

  seedDatabaseIfEmpty()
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
