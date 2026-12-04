import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { TachiClient } from "@tachibtc/tachi-sdk-ts";
import { decodeErrorResult, decodeFunctionData, decodeFunctionResult, encodeFunctionData, type Hex } from "viem";
import { serialize } from "./mutex";
import { ACCOUNT_ADDRESS, CONTRACT_ADDRESS } from "./policy";
import { VAULT_ABI } from "./vaultAbi";

export const TACHI_RPC = "https://rpc-signet.tachibtc.com";
export const tachi = new TachiClient({ baseUrl: TACHI_RPC });

const SPENT_PATH = path.join(process.cwd(), ".spent-txs.json");

export class PaymentError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "PaymentError";
    this.status = status;
  }
}

export function explainRevert(returnData?: string): string {
  if (!returnData || returnData === "0x") return "execution reverted";
  try {
    return decodeErrorResult({ abi: VAULT_ABI, data: returnData as Hex }).errorName;
  } catch {
    return "execution reverted";
  }
}

export type SettledBuy = {
  txHash: string;
  productId: number;
  priceTokens: number;
  explorer: string;
};

export type AccountSnapshot = {
  address: string;
  balanceTokens: number;
  capTokens: number;
  dailyCapTokens: number;
  spentTodayTokens: number;
  remainingTodayTokens: number;
};

export type CapSnapshot = {
  capTokens: number;
  dailyCapTokens: number;
};

/** Load the signed transaction from Tachi and accept it only if `buy(productId)` succeeded. */
export function verifyBuy(txHash: string, productId: number, quoteTokens: number): Promise<SettledBuy> {
  return serialize(() => verifyBuyLocked(txHash, productId, quoteTokens));
}

async function verifyBuyLocked(txHash: string, productId: number, quoteTokens: number): Promise<SettledBuy> {
  const spent = loadSpent();
  if (spent.has(txHash)) {
    throw new PaymentError("This transaction already paid for a generation.", 409);
  }

  let hex: string;
  try {
    const raw = await tachi.getRawTransaction(txHash);
    hex = raw.hex;
  } catch {
    throw new PaymentError("No transaction with that hash is on Tachi yet.", 402);
  }

  const parsed = decodeCall(hex);
  const digest = createHash("sha256").update(parsed.bytes).digest("hex");
  if (digest !== txHash) {
    throw new PaymentError("Transaction bytes do not hash to the claimed id.", 402);
  }
  if (parsed.type !== 9 || parsed.to !== CONTRACT_ADDRESS.slice(2).toLowerCase()) {
    throw new PaymentError("Transaction is not a call to the Frame402 contract.", 402);
  }

  let bought: bigint;
  try {
    const decoded = decodeFunctionData({ abi: VAULT_ABI, data: parsed.data });
    if (decoded.functionName !== "buy") throw new Error("not buy");
    bought = decoded.args[0];
  } catch {
    throw new PaymentError("Transaction is not a buy() call.", 402);
  }
  if (bought !== BigInt(productId)) {
    throw new PaymentError(`Transaction bought product ${bought}, not ${productId}.`, 402);
  }

  let receipt;
  try {
    receipt = await tachi.getEvmReceipt(txHash);
  } catch (error) {
    const pending = error instanceof Error && error.message.includes("no evm receipt");
    throw new PaymentError(pending ? "Transaction is not in a block yet." : "Tachi did not return a receipt.", 402);
  }
  if (receipt.status !== 1) {
    const reason = explainRevert(receipt.return_data);
    throw new PaymentError(
      reason === "OverCap"
        ? "Receipt status 0: the contract reverted with OverCap."
        : `Receipt status 0: the contract reverted with ${reason}.`,
      403,
    );
  }

  const priceTokens = await productPrice(productId);
  if (priceTokens !== quoteTokens) {
    throw new PaymentError(`Contract price is ${priceTokens} tokens. The quote was ${quoteTokens}.`, 402);
  }

  spent.add(txHash);
  writeFileSync(SPENT_PATH, JSON.stringify([...spent], null, 2));

  return {
    txHash,
    productId,
    priceTokens,
    explorer: `https://signet.tachibtcscan.com/tx/${txHash}`,
  };
}

export async function readAccount(): Promise<AccountSnapshot> {
  const [balanceTokens, spentTodayTokens, remainingTodayTokens, caps] = await Promise.all([
    readUint("balanceOf", [ACCOUNT_ADDRESS]),
    readUint("spentOnCurrentDay", [ACCOUNT_ADDRESS]),
    readUint("remainingToday", [ACCOUNT_ADDRESS]),
    readCaps(),
  ]);
  return {
    address: ACCOUNT_ADDRESS,
    balanceTokens,
    capTokens: caps.capTokens,
    dailyCapTokens: caps.dailyCapTokens,
    spentTodayTokens,
    remainingTodayTokens,
  };
}

export async function readCaps(): Promise<CapSnapshot> {
  const [capTokens, dailyCapTokens] = await Promise.all([readUint("maxPerBuy"), readUint("maxPerDay")]);
  return { capTokens, dailyCapTokens };
}

async function readUint(
  functionName: "balanceOf" | "maxPerBuy" | "maxPerDay" | "spentToday" | "spentOnCurrentDay" | "remainingToday",
  args: readonly [`0x${string}`] | readonly [] = [],
): Promise<number> {
  const data = encodeFunctionData({
    abi: VAULT_ABI,
    functionName,
    args,
  });
  const call = await tachi.evmCall({ to: CONTRACT_ADDRESS, data });
  if (call.status !== 1 || !call.return_data) {
    throw new PaymentError(`Could not read ${functionName} from the contract.`, 502);
  }
  const decoded = decodeFunctionResult({
    abi: VAULT_ABI,
    functionName,
    data: call.return_data as Hex,
  });
  const value = Array.isArray(decoded) ? decoded[0] : decoded;
  return Number(value);
}

async function productPrice(productId: number): Promise<number> {
  const data = encodeFunctionData({
    abi: VAULT_ABI,
    functionName: "products",
    args: [BigInt(productId)],
  });
  const call = await tachi.evmCall({ to: CONTRACT_ADDRESS, data });
  if (call.status !== 1 || !call.return_data) {
    throw new PaymentError("Could not read the product from the contract.", 502);
  }
  const [price] = decodeFunctionResult({
    abi: VAULT_ABI,
    functionName: "products",
    data: call.return_data as Hex,
  });
  return Number(price);
}

function loadSpent(): Set<string> {
  try {
    const parsed = JSON.parse(readFileSync(SPENT_PATH, "utf8")) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is string => typeof item === "string"));
  } catch {
    return new Set();
  }
}

function decodeCall(hex: string): { bytes: Uint8Array; type: number; to: string; data: Hex } {
  const raw = hex.startsWith("0x") ? hex.slice(2) : hex;
  const bytes = Uint8Array.from(Buffer.from(raw, "hex"));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;
  const take = (size: number) => {
    if (offset + size > bytes.length) throw new PaymentError("Transaction could not be decoded.", 402);
    const start = offset;
    offset += size;
    return start;
  };
  const u8 = () => view.getUint8(take(1));
  const u16 = () => view.getUint16(take(2));
  const u32 = () => view.getUint32(take(4));
  const skip = (size: number) => {
    take(size);
  };

  u8();
  const type = u8();
  const inputs = u16();
  for (let i = 0; i < inputs; i++) {
    skip(32 + 32 + 4 + 8);
    skip(u16());
  }
  const outputs = u16();
  for (let i = 0; i < outputs; i++) {
    skip(u16());
    skip(8);
    skip(u16());
  }
  skip(8);
  skip(8);
  skip(u16());
  skip(u16());
  skip(u32());
  skip(8 + 8);

  if (offset === bytes.length) {
    throw new PaymentError("Transaction has no contract call.", 402);
  }
  const to = Buffer.from(bytes.slice(take(20), offset)).toString("hex");
  const dataLen = u32();
  const dataStart = take(dataLen);
  const data = `0x${Buffer.from(bytes.slice(dataStart, offset)).toString("hex")}` as Hex;
  if (offset !== bytes.length) throw new PaymentError("Transaction could not be decoded.", 402);
  return { bytes, type, to, data };
}
