import { eq } from "drizzle-orm";
import { db, systemSettingsTable } from "@workspace/db";
import {
  ensureSystemSettings,
  hashAdminPassword,
  INITIAL_ADMIN_PASSWORD,
} from "./shop-helpers";
import { logger } from "./logger";

// One-time migration prefixes for the previous forgotten admin password hashes
const LEGACY_RESET_HASH_PREFIXES = ["acd1b4b55bd6", "3b7192fcc8ae"];

export async function seedDatabaseIfEmpty() {
  try {
    // Only ensure system_settings row exists — keep all orders, deposits, wallets, and catalogs at 0 until admin/users create real data.
    const settings = await ensureSystemSettings();
    const currentHash = settings.adminPasswordHash ?? "";
    if (
      !currentHash ||
      LEGACY_RESET_HASH_PREFIXES.some((prefix) => currentHash.startsWith(prefix))
    ) {
      await db
        .update(systemSettingsTable)
        .set({ adminPasswordHash: hashAdminPassword(INITIAL_ADMIN_PASSWORD) })
        .where(eq(systemSettingsTable.id, settings.id));
      logger.info("Applied one-time Admin password reset to new credentials.");
    }
    logger.info("System settings initialized (clean zero-state store).");
  } catch (err) {
    logger.error({ err }, "Failed to initialize system settings");
  }
}
