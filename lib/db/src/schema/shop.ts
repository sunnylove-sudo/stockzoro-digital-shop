import {
  pgTable,
  serial,
  text,
  integer,
  doublePrecision,
  boolean,
  timestamp,
  bigint,
} from "drizzle-orm/pg-core";

export const categoriesTable = pgTable("categories", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  description: text("description"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const productsTable = pgTable("products", {
  id: serial("id").primaryKey(),
  categoryId: integer("category_id")
    .notNull()
    .references(() => categoriesTable.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  customEmojiId: text("custom_emoji_id"),
  retailPrice: doublePrecision("retail_price").notNull(),
  wholesalePrice: doublePrecision("wholesale_price").notNull(),
  costPrice: doublePrecision("cost_price").notNull(),
  discountPercent: doublePrecision("discount_percent").notNull().default(0),
  deliveryType: text("delivery_type").notNull().default("auto"),
  allowPrebooking: boolean("allow_prebooking").notNull().default(true),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const inventoryTable = pgTable("inventory", {
  id: serial("id").primaryKey(),
  productId: integer("product_id")
    .notNull()
    .references(() => productsTable.id, { onDelete: "cascade" }),
  credentialPayload: text("credential_payload").notNull(),
  status: text("status").notNull().default("available"),
  assignedOrderId: integer("assigned_order_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const accountsTable = pgTable("accounts", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email"),
  telegramUsername: text("telegram_username"),
  telegramChatId: text("telegram_chat_id"),
  role: text("role").notNull().default("customer"),
  status: text("status").notNull().default("active"),
  walletBalance: doublePrecision("wallet_balance").notNull().default(0),
  totalSpent: doublePrecision("total_spent").notNull().default(0),
  businessName: text("business_name"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const depositsTable = pgTable("wallet_deposits", {
  id: serial("id").primaryKey(),
  accountId: integer("account_id")
    .notNull()
    .references(() => accountsTable.id, { onDelete: "cascade" }),
  method: text("method").notNull(),
  amount: doublePrecision("amount").notNull(),
  exactAmount: doublePrecision("exact_amount"),
  feeAmount: doublePrecision("fee_amount").notNull().default(0),
  netCredit: doublePrecision("net_credit").notNull(),
  referenceId: text("reference_id").notNull(),
  txHash: text("tx_hash"),
  status: text("status").notNull().default("pending"),
  verificationNote: text("verification_note"),
  expiresAt: timestamp("expires_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  verifiedAt: timestamp("verified_at"),
});

export const walletTransactionsTable = pgTable("wallet_transactions", {
  id: serial("id").primaryKey(),
  accountId: integer("account_id")
    .notNull()
    .references(() => accountsTable.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  amount: doublePrecision("amount").notNull(),
  balanceAfter: doublePrecision("balance_after").notNull(),
  description: text("description").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const ordersTable = pgTable("orders", {
  id: serial("id").primaryKey(),
  orderCode: text("order_code").notNull().unique(),
  accountId: integer("account_id")
    .notNull()
    .references(() => accountsTable.id, { onDelete: "cascade" }),
  productId: integer("product_id")
    .notNull()
    .references(() => productsTable.id, { onDelete: "cascade" }),
  quantity: integer("quantity").notNull().default(1),
  unitPrice: doublePrecision("unit_price").notNull(),
  totalAmount: doublePrecision("total_amount").notNull(),
  profitAmount: doublePrecision("profit_amount").notNull(),
  channel: text("channel").notNull().default("web"),
  deliveryType: text("delivery_type").notNull().default("auto"),
  status: text("status").notNull().default("pending"),
  deliveredPayload: text("delivered_payload"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  deliveredAt: timestamp("delivered_at"),
});

export const prebookingsTable = pgTable("prebookings", {
  id: serial("id").primaryKey(),
  accountId: integer("account_id")
    .notNull()
    .references(() => accountsTable.id, { onDelete: "cascade" }),
  productId: integer("product_id")
    .notNull()
    .references(() => productsTable.id, { onDelete: "cascade" }),
  quantity: integer("quantity").notNull(),
  unitWholesalePrice: doublePrecision("unit_wholesale_price").notNull(),
  reservedAmount: doublePrecision("reserved_amount").notNull(),
  status: text("status").notNull().default("reserved"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const resellerApiKeysTable = pgTable("reseller_api_keys", {
  id: serial("id").primaryKey(),
  accountId: integer("account_id")
    .notNull()
    .references(() => accountsTable.id, { onDelete: "cascade" }),
  label: text("label").notNull(),
  keyPrefix: text("key_prefix").notNull(),
  keyHash: text("key_hash").notNull().unique(),
  webhookUrl: text("webhook_url"),
  isActive: boolean("is_active").notNull().default(true),
  requestCount: integer("request_count").notNull().default(0),
  lastUsedAt: timestamp("last_used_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const apiUsageLogsTable = pgTable("api_usage_logs", {
  id: serial("id").primaryKey(),
  accountId: integer("account_id")
    .notNull()
    .references(() => accountsTable.id, { onDelete: "cascade" }),
  endpoint: text("endpoint").notNull(),
  method: text("method").notNull(),
  statusCode: integer("status_code").notNull(),
  latencyMs: integer("latency_ms").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const broadcastsTable = pgTable("broadcasts", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  message: text("message").notNull(),
  audience: text("audience").notNull().default("all"),
  recipientCount: integer("recipient_count").notNull().default(0),
  channel: text("channel").notNull().default("telegram+web"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const supportTicketsTable = pgTable("support_tickets", {
  id: serial("id").primaryKey(),
  accountId: integer("account_id").references(() => accountsTable.id, {
    onDelete: "set null",
  }),
  accountName: text("account_name").notNull(),
  telegramUsername: text("telegram_username"),
  subject: text("subject").notNull(),
  message: text("message").notNull(),
  adminReply: text("admin_reply"),
  status: text("status").notNull().default("open"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const activityLogsTable = pgTable("activity_logs", {
  id: serial("id").primaryKey(),
  actor: text("actor").notNull(),
  action: text("action").notNull(),
  category: text("category").notNull(),
  details: text("details").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const systemSettingsTable = pgTable("system_settings", {
  id: serial("id").primaryKey(),
  storeName: text("store_name").notNull().default("Pak Digital Shop"),
  maintenanceMode: boolean("maintenance_mode").notNull().default(false),
  maintenanceMessage: text("maintenance_message")
    .notNull()
    .default(
      "Store is currently undergoing scheduled maintenance. Please check back shortly.",
    ),
  adminNotificationsEnabled: boolean("admin_notifications_enabled")
    .notNull()
    .default(true),
  newProductNotifyEnabled: boolean("new_product_notify_enabled")
    .notNull()
    .default(true),
  binanceUid: text("binance_uid").notNull().default("482910537"),
  bep20Address: text("bep20_address")
    .notNull()
    .default("0x742d35Cc6634C0532925a3b844Bc454e4438f44e"),
  minDepositUsd: doublePrecision("min_deposit_usd").notNull().default(5),
  bep20FeePercent: doublePrecision("bep20_fee_percent").notNull().default(0),
  paymentWindowMinutes: integer("payment_window_minutes").notNull().default(5),
  bscScannerActive: boolean("bsc_scanner_active").notNull().default(true),
  telegramBotUsername: text("telegram_bot_username")
    .notNull()
    .default("@StockZoroBot"),
  supportBotUsername: text("support_bot_username")
    .notNull()
    .default("@PakDigitalSupportBot"),
  telegramBotToken: text("telegram_bot_token"),
  bscScanApiKey: text("bsc_scan_api_key"),
  botStartEmojiId: text("bot_start_emoji_id"),
  botWelcomeMessage: text("bot_welcome_message")
    .notNull()
    .default("Available Products — choose an item below:"),
  searchEmojiId: text("search_emoji_id"),
  availableEmojiId: text("available_emoji_id"),
  paymentEmojiId: text("payment_emoji_id"),
  paymentInstructions: text("payment_instructions")
    .notNull()
    .default(
      "Send the exact USDT BEP20 amount shown within 5 minutes. BscScan auto-verification runs 24/7.",
    ),
  forceJoinEnabled: boolean("force_join_enabled").notNull().default(false),
  forceJoinChannel: text("force_join_channel"),
  forceJoinUrl: text("force_join_url"),
  forceJoinEmojiId: text("force_join_emoji_id"),
  forceJoinMessage: text("force_join_message")
    .notNull()
    .default(
      "Please join our official Telegram channel first to browse products and receive updates.",
    ),
  googleDriveFolderId: text("google_drive_folder_id"),
  autoBackupEnabled: boolean("auto_backup_enabled").notNull().default(true),
  lastBackupAt: timestamp("last_backup_at"),
  themeConfig: text("theme_config"),
  botButtonLabels: text("bot_button_labels"),
  botButtonColors: text("bot_button_colors"),
  botStartTemplate: text("bot_start_template"),
  adminPasswordHash: text("admin_password_hash"),
  adminPortalSlug: text("admin_portal_slug"),
});

export const telegramEmojisTable = pgTable("telegram_emojis", {
  id: serial("id").primaryKey(),
  label: text("label").notNull(),
  symbol: text("symbol").notNull().default("★"),
  customEmojiId: text("custom_emoji_id"),
  setName: text("set_name"),
  previewFileId: text("preview_file_id"),
  mediaType: text("media_type"),
  customImageUrl: text("custom_image_url"),
  category: text("category").notNull().default("general"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Shared across all production instances: guarantees each Telegram update is handled exactly once
export const telegramProcessedUpdatesTable = pgTable("telegram_processed_updates", {
  updateId: bigint("update_id", { mode: "number" }).primaryKey(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Shared across all production instances: one-tap Telegram-to-Browser login handshakes for /app
export const telegramWebappLoginsTable = pgTable("telegram_webapp_logins", {
  code: text("code").primaryKey(),
  accountId: integer("account_id").references(() => accountsTable.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Per-reseller product overrides (custom name with premium emojis, description, custom selling price)
export const resellerProductOverridesTable = pgTable("reseller_product_overrides", {
  id: serial("id").primaryKey(),
  accountId: integer("account_id")
    .notNull()
    .references(() => accountsTable.id, { onDelete: "cascade" }),
  productId: integer("product_id")
    .notNull()
    .references(() => productsTable.id, { onDelete: "cascade" }),
  customName: text("custom_name"),
  customDescription: text("custom_description"),
  customEmojiId: text("custom_emoji_id"),
  customPrice: doublePrecision("custom_price"),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});
