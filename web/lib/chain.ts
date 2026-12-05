import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { TachiClient } from "@tachibtc/tachi-sdk-ts";
import { decodeErrorResult, decodeFunctionData, decodeFunctionResult, encodeFunctionData, type Hex } from "viem";
import { serialize } from "./mutex";
import { CONTRACT_ADDRESS } from "./policy";
import { VAULT_ABI } from "./vaultAbi";

export const TACHI_RPC = "https://rpc-signet.tachibtc.com";
export const tachi = new TachiClient({ baseUrl: TACHI_RPC });

const SPENT_PATH =
  process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME
    ? path.join("/tmp", "frame402-spent-txs.json")
    : path.join(process.cwd(), ".spent-txs.json");

const memorySpent = new Set<string>();

async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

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
  agentId: number;
  productId: number;
  priceTokens: number;
  explorer: string;
};

export type AgentSnapshot = {
  agentId: number;
  balanceTokens: number;
  capTokens: number;
  dailyCapTokens: number;
  spentTodayTokens: number;
  remainingTodayTokens: number;
};

/** Load the signed transaction from Tachi and accept it only if buy(agentId, productId) succeeded. */
export function verifyBuy(
  txHash: string,
  agentId: number,
  productId: number,
  quoteTokens: number,
): Promise<SettledBuy> {
  return serialize(() => verifyBuyLocked(txHash, agentId, productId, quoteTokens));
}

async function verifyBuyLocked(
  txHash: string,
  agentId: number,
  productId: number,
  quoteTokens: number,
): Promise<SettledBuy> {
  const spent = loadSpent();
  if (spent.has(txHash) || memorySpent.has(txHash)) {
    throw new PaymentError("This transaction already paid for a generation.", 409);
  }

  // Taurus returns the hash before the node always has the raw tx / receipt.
  let hex = "";
  for (let attempt = 0; attempt < 45; attempt++) {
    try {
      const raw = await tachi.getRawTransaction(txHash);
      hex = raw.hex;
      break;
    } catch {
      await sleep(1_000);
    }
  }
  if (!hex) {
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

  let boughtAgent: bigint;
  let boughtProduct: bigint;
  try {
    const decoded = decodeFunctionData({ abi: VAULT_ABI, data: parsed.data });
    if (decoded.functionName !== "buy") throw new Error("not buy");
    boughtAgent = decoded.args[0];
    boughtProduct = decoded.args[1];
  } catch {
    throw new PaymentError("Transaction is not a buy() call.", 402);
  }
  if (boughtAgent !== BigInt(agentId)) {
    throw new PaymentError(`Transaction spent agent ${boughtAgent}, not ${agentId}.`, 402);
  }
  if (boughtProduct !== BigInt(productId)) {
    throw new PaymentError(`Transaction bought product ${boughtProduct}, not ${productId}.`, 402);
  }

  let receipt: Awaited<ReturnType<typeof tachi.getEvmReceipt>> | undefined;
  for (let attempt = 0; attempt < 45; attempt++) {
    try {
      receipt = await tachi.getEvmReceipt(txHash);
      break;
    } catch (error) {
      const pending = error instanceof Error && error.message.includes("no evm receipt");
      if (!pending && attempt > 2) {
        throw new PaymentError("Tachi did not return a receipt.", 402);
      }
      await sleep(1_000);
    }
  }
  if (!receipt) {
    throw new PaymentError("Transaction is not in a block yet.", 402);
  }
  if (receipt.status !== 1) {
    const reason = explainRevert(receipt.return_data);
    throw new PaymentError(`Receipt status 0: the contract reverted with ${reason}.`, 403);
  }

  const priceTokens = await productPrice(productId);
  if (priceTokens !== quoteTokens) {
    throw new PaymentError(`Contract price is ${priceTokens} tokens. The quote was ${quoteTokens}.`, 402);
  }

  memorySpent.add(txHash);
  spent.add(txHash);
  try {
    writeFileSync(SPENT_PATH, JSON.stringify([...spent], null, 2));
  } catch {
    // Vercel / serverless FS can be read-only outside /tmp; memorySpent still covers this instance.
  }

  return {
    txHash,
    agentId,
    productId,
    priceTokens,
    explorer: `https://signet.tachibtcscan.com/tx/${txHash}`,
  };
}

export async function readAgent(agentId: number): Promise<AgentSnapshot> {
  const data = encodeFunctionData({
    abi: VAULT_ABI,
    functionName: "agents",
    args: [BigInt(agentId)],
  });
  const call = await tachi.evmCall({ to: CONTRACT_ADDRESS, data });
  if (call.status !== 1 || !call.return_data) {
    throw new PaymentError("Could not read the agent from the contract.", 502);
  }
  const decoded = decodeFunctionResult({
    abi: VAULT_ABI,
    functionName: "agents",
    data: call.return_data as Hex,
  }) as readonly [boolean, bigint, bigint, bigint, bigint, bigint];
  const [exists, balance, maxPerBuy, maxPerDay] = decoded;
  if (!exists) throw new PaymentError(`Agent ${agentId} is not on the contract.`, 404);

  const [spentTodayTokens, remainingTodayTokens] = await Promise.all([
    readUint("spentOnCurrentDay", [BigInt(agentId)]),
    readUint("remainingToday", [BigInt(agentId)]),
  ]);

  return {
    agentId,
    balanceTokens: Number(balance),
    capTokens: Number(maxPerBuy),
    dailyCapTokens: Number(maxPerDay),
    spentTodayTokens,
    remainingTodayTokens,
  };
}

async function readUint(
  functionName: "spentOnCurrentDay" | "remainingToday",
  args: readonly [bigint],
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
  return Number(decoded);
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
  }) as readonly [bigint, bigint];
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
