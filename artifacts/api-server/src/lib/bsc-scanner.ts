import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import {
  db,
  accountsTable,
  depositsTable,
  walletTransactionsTable,
} from "@workspace/db";
import {
  ensureSystemSettings,
  fulfillWebsiteInvoiceOrderIfLinked,
  getActiveBscScanApiKey,
  logActivity,
  roundMoney,
  sendTelegramMessage,
} from "./shop-helpers";
import { logger } from "./logger";

const USDT_BEP20_CONTRACT = "0x55d398326f99059ff775485246999027b3197955";
const ERC20_TRANSFER_TOPIC =
  "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

export async function generateUniqueExactAmount(
  baseAmount: number,
): Promise<number> {
  // Never charge extra cents to identify a buyer. New payments require their TxID.
  return roundMoney(baseAmount);
}

/**
 * Generates a unique specific BEP20 deposit amount using tiny 3-decimal micro-offsets
 * (+$0.001 to +$0.019, e.g. $10 -> 10.005 USDT — under 1 cent!) so users never pay
 * a noticeable extra fee while concurrent deposits remain uniquely verifiable on-chain.
 */
export async function generateUniqueDepositAmount(
  baseAmount: number,
): Promise<number> {
  const base = Math.round(Math.max(0.1, baseAmount) * 1000) / 1000;
  const nowMs = Date.now();
  const pending = await db
    .select({
      exactAmount: depositsTable.exactAmount,
      expiresAt: depositsTable.expiresAt,
    })
    .from(depositsTable)
    .where(
      and(
        eq(depositsTable.method, "usdt_bep20"),
        eq(depositsTable.status, "pending"),
      ),
    );

  const activeAmounts = pending
    .filter((p) => !p.expiresAt || p.expiresAt.getTime() > nowMs)
    .map((p) => p.exactAmount)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));

  // Prefer tiny micro-offsets +0.001 .. +0.009 first (e.g. 10.005), then +0.011 .. +0.019
  const startStep = 1 + (crypto.randomBytes(1)[0] % 9); // 1..9 thousandths ($0.001..$0.009)
  for (let i = 0; i < 9; i++) {
    const millis = 1 + ((startStep - 1 + i) % 9);
    const candidate = Math.round((base + millis * 0.001) * 1000) / 1000;
    if (activeAmounts.every((existing) => Math.abs(existing - candidate) >= 0.0008)) {
      return candidate;
    }
  }

  // Secondary micro-band (+0.011 .. +0.019) if all 9 primary slots are busy
  for (let millis = 11; millis <= 19; millis++) {
    const candidate = Math.round((base + millis * 0.001) * 1000) / 1000;
    if (activeAmounts.every((existing) => Math.abs(existing - candidate) >= 0.0008)) {
      return candidate;
    }
  }

  return Math.round((base + 0.005) * 1000) / 1000;
}

interface IncomingBscTransfer {
  txHash: string;
  toAddress: string;
  amountUsdt: number;
  timestampSec: number;
}

async function fetchBscScanTransfers(
  walletAddress: string,
): Promise<IncomingBscTransfer[]> {
  const apiKey = (await getActiveBscScanApiKey()) ?? "";
  const cleanAddr = walletAddress.trim().toLowerCase();

  try {
    const url = new URL("https://api.bscscan.com/api");
    url.searchParams.set("module", "account");
    url.searchParams.set("action", "tokentx");
    url.searchParams.set("contractaddress", USDT_BEP20_CONTRACT);
    url.searchParams.set("address", cleanAddr);
    url.searchParams.set("page", "1");
    url.searchParams.set("offset", "30");
    url.searchParams.set("sort", "desc");
    if (apiKey) {
      url.searchParams.set("apikey", apiKey);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(url.toString(), { signal: controller.signal });
    clearTimeout(timer);

    if (res.ok) {
      const json = (await res.json()) as {
        status?: string;
        result?: Array<{
          hash?: string;
          to?: string;
          value?: string;
          tokenDecimal?: string;
          timeStamp?: string;
        }>;
      };

      if (json.status === "1" && Array.isArray(json.result)) {
        return json.result
          .filter((tx) => tx.to?.toLowerCase() === cleanAddr && tx.hash && tx.value)
          .map((tx) => {
            const decimals = Number(tx.tokenDecimal ?? 18);
            const raw = BigInt(tx.value!);
            const divisor = 10n ** BigInt(Math.max(0, decimals - 6));
            const amountUsdt = Number(raw / divisor) / 1_000_000;
            return {
              txHash: tx.hash!,
              toAddress: cleanAddr,
              amountUsdt,
              timestampSec: Number(tx.timeStamp ?? Math.floor(Date.now() / 1000)),
            };
          });
      }
    }
  } catch (err) {
    logger.warn({ err }, "BscScan API poll failed, trying BSC RPC fallback");
  }

  // Fallback: query recent BSC Mainnet blocks via public RPC eth_getLogs
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const blockRes = await fetch("https://bsc-dataseed.binance.org/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "eth_blockNumber",
        params: [],
      }),
    });
    clearTimeout(timer);
    if (!blockRes.ok) return [];
    const blockJson = (await blockRes.json()) as { result?: string };
    if (!blockJson.result) return [];

    const latestBlock = parseInt(blockJson.result, 16);
    const fromBlock = Math.max(0, latestBlock - 120); // ~6 minutes on BSC (3s/block)
    const paddedTo =
      "0x" + cleanAddr.replace(/^0x/, "").padStart(64, "0");

    const logsController = new AbortController();
    const logsTimer = setTimeout(() => logsController.abort(), 8000);
    const logsRes = await fetch("https://bsc-dataseed.binance.org/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: logsController.signal,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "eth_getLogs",
        params: [
          {
            fromBlock: "0x" + fromBlock.toString(16),
            toBlock: "latest",
            address: USDT_BEP20_CONTRACT,
            topics: [ERC20_TRANSFER_TOPIC, null, paddedTo],
          },
        ],
      }),
    });
    clearTimeout(logsTimer);
    if (!logsRes.ok) return [];

    const logsJson = (await logsRes.json()) as {
      result?: Array<{ transactionHash?: string; data?: string }>;
    };

    if (!Array.isArray(logsJson.result)) return [];
    const nowSec = Math.floor(Date.now() / 1000);

    return logsJson.result
      .filter((l) => l.transactionHash && l.data)
      .map((l) => {
        const raw = BigInt(l.data!);
        const amountUsdt = Number(raw / 1_000_000_000_000n) / 1_000_000;
        return {
          txHash: l.transactionHash!,
          toAddress: cleanAddr,
          amountUsdt,
          timestampSec: nowSec,
        };
      });
  } catch (err) {
    logger.warn({ err }, "BSC RPC fallback poll failed");
    return [];
  }
}

let scanning = false;

export async function scanBscDepositsOnce() {
  if (scanning) return;
  scanning = true;

  try {
    const settings = await ensureSystemSettings();
    const now = new Date();

    const pendingBep20 = await db
      .select()
      .from(depositsTable)
      .where(
        and(
          eq(depositsTable.method, "usdt_bep20"),
          eq(depositsTable.status, "pending"),
        ),
      );

    if (pendingBep20.length === 0) return;

    // 1. Expire invoices past the 5-minute window
    const activePending: Array<typeof depositsTable.$inferSelect> = [];
    for (const dep of pendingBep20) {
      if (dep.expiresAt && dep.expiresAt.getTime() < now.getTime()) {
        await db
          .update(depositsTable)
          .set({
            status: "expired",
            verificationNote: `Expired after ${settings.paymentWindowMinutes}-minute payment window without matching BEP20 transfer.`,
          })
          .where(eq(depositsTable.id, dep.id));
        await logActivity(
          "BscScan Watcher",
          "DEPOSIT_EXPIRED",
          "payment",
          `BEP20 invoice #${dep.id} ($${dep.exactAmount?.toFixed(2) ?? dep.amount.toFixed(2)}) expired after ${settings.paymentWindowMinutes} min`,
        );
      } else {
        activePending.push(dep);
      }
    }

    if (activePending.length === 0 || !settings.bscScannerActive) return;

    // 2. Fetch incoming USDT BEP20 transfers for the store's BEP20 address
    const transfers = await fetchBscScanTransfers(settings.bep20Address);
    if (transfers.length === 0) return;

    // Collect already-used txHashes so a single tx can never credit twice
    const allDeps = await db
      .select({ txHash: depositsTable.txHash })
      .from(depositsTable)
      .where(eq(depositsTable.status, "verified"));
    const usedHashes = new Set(
      allDeps.map((d) => d.txHash?.toLowerCase()).filter(Boolean),
    );

    for (const dep of activePending) {
      const targetAmount = dep.exactAmount ?? dep.amount;
      const createdSec = Math.floor(dep.createdAt.getTime() / 1000) - 60;
      const isProductOrder = /ProductID:\s*\d+/i.test(dep.verificationNote ?? "");
      const hasUniqueDepositOffset = !isProductOrder && Math.abs(targetAmount - dep.amount) > 0.0001;

      // Equal-price product invoices require a TxID so two buyers of the same product never collide.
      // Wallet deposits with a unique micro-decimal amount (e.g. 10.005) auto-confirm on exact match OR ±$0.015 rounding tolerance.
      if (!dep.txHash && !hasUniqueDepositOffset) continue;

      // 1. Exact micro-precision match (matches 10.005 to 10.005 within 0.0005)
      let match = transfers.find(
        (tx) =>
          !usedHashes.has(tx.txHash.toLowerCase()) &&
          tx.timestampSec >= createdSec &&
          (!dep.txHash || tx.txHash.toLowerCase() === dep.txHash.toLowerCase()) &&
          Math.abs(tx.amountUsdt - targetAmount) <= (hasUniqueDepositOffset ? 0.0005 : 0.001),
      );

      // 2. Small rounding / 1-cent tolerance (±$0.015 USDT) if wallet/exchange trims or shifts a tiny amount
      if (!match && hasUniqueDepositOffset) {
        match = transfers.find((tx) => {
          if (usedHashes.has(tx.txHash.toLowerCase()) || tx.timestampSec < createdSec) return false;
          if (dep.txHash && tx.txHash.toLowerCase() !== dep.txHash.toLowerCase()) return false;
          const diff = Math.abs(tx.amountUsdt - targetAmount);
          if (diff > 0.015) return false;
          // Ensure no other active pending deposit is closer to this transfer
          const anotherCloser = activePending.some(
            (other) =>
              other.id !== dep.id &&
              Math.abs(tx.amountUsdt - (other.exactAmount ?? other.amount)) < diff,
          );
          return !anotherCloser;
        });
      }

      if (!match) continue;

      usedHashes.add(match.txHash.toLowerCase());

      const [account] = await db
        .select()
        .from(accountsTable)
        .where(eq(accountsTable.id, dep.accountId));
      if (!account) continue;

      // Credit the actual received on-chain USDT for custom wallet deposits (or dep.netCredit for exact product orders)
      const creditedAmount = hasUniqueDepositOffset ? roundMoney(match.amountUsdt) : dep.netCredit;
      const newBalance = roundMoney(account.walletBalance + creditedAmount);

      await db
        .update(depositsTable)
        .set({
          status: "verified",
          txHash: match.txHash,
          referenceId: dep.referenceId,
          netCredit: creditedAmount,
          verifiedAt: new Date(),
          verificationNote: `${dep.verificationNote ?? ""} · Auto-verified on-chain: ${match.amountUsdt.toFixed(2)} USDT matched.`,
        })
        .where(eq(depositsTable.id, dep.id));

      await db
        .update(accountsTable)
        .set({ walletBalance: newBalance })
        .where(eq(accountsTable.id, account.id));

      await db.insert(walletTransactionsTable).values({
        accountId: account.id,
        type: "deposit",
        amount: creditedAmount,
        balanceAfter: newBalance,
        description: `BEP20 Auto-Verified (${match.amountUsdt.toFixed(2)} USDT, TX ${match.txHash.slice(0, 10)}...)`,
      });

      await logActivity(
        "BscScan Watcher",
        "BEP20_AUTO_MATCHED",
        "payment",
        `Auto-verified $${creditedAmount.toFixed(2)} net credit for ${account.name} (received ${match.amountUsdt.toFixed(2)} USDT, target ${targetAmount.toFixed(2)} USDT, tx ${match.txHash.slice(0, 14)}...)`,
      );

      const linked = await fulfillWebsiteInvoiceOrderIfLinked({
        account,
        originalNote: dep.verificationNote,
        newBalanceAfterDeposit: newBalance,
      });

      if (!linked.fulfilled) {
        const emojiPrefix = settings.paymentEmojiId
          ? `<tg-emoji emoji-id="${settings.paymentEmojiId}">✅</tg-emoji> `
          : "";
        await sendTelegramMessage(
          account.telegramChatId,
          `${emojiPrefix}<b>Deposit Confirmed!</b>\nReceived: <code>${match.amountUsdt.toFixed(2)} USDT</code> (BEP20)\nCredited to Wallet: <b>$${creditedAmount.toFixed(2)} USDT</b>\nNew Wallet Balance: <b>$${newBalance.toFixed(2)} USDT</b>`,
        );
      }
    }
  } catch (err) {
    logger.error({ err }, "BscScan 24/7 scanner error");
  } finally {
    scanning = false;
  }
}

let scannerInterval: ReturnType<typeof setInterval> | null = null;

export function startBscScannerWorker() {
  if (scannerInterval) return;
  logger.info("Starting 24/7 BscScan USDT BEP20 auto-payment verification worker (15s interval)");
  scannerInterval = setInterval(() => {
    scanBscDepositsOnce().catch(() => {});
  }, 15_000);
}
