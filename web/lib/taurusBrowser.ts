import { encodeFunctionData, type Hex } from "viem";
import { CONTRACT_ADDRESS } from "./policy";
import { VAULT_ABI } from "./vaultAbi";

export const TAURUS_EXTENSION_URL =
  "https://chromewebstore.google.com/detail/taurus-vault/jelaccmjgipfegedpbdlgmmhikjhmnlo";

export type TachiAccount = {
  btcAddress: string;
  pubKey: string;
  network: string;
};

export type TachiProvider = {
  isTachi: true;
  connect: () => Promise<{ accepted?: boolean } | void>;
  getAccountInfo: () => Promise<{ address: string; publicKeyHex: string; network?: string }>;
  signEvmTx: (req: {
    network: string;
    type: "call" | "deploy";
    data: string;
    to?: string;
    gasLimit: string;
    gasPrice: string;
    broadcast: boolean;
  }) => Promise<{
    txHash?: string;
    from?: string;
    broadcast?: { code?: number; log?: string };
  }>;
};

declare global {
  interface Window {
    tachi?: TachiProvider;
  }
}

/** Remix / Taurus Vault injects `window.tachi` (not MetaMask, not Xverse). */
export function getTachi(): TachiProvider | null {
  if (typeof window === "undefined") return null;
  const provider = window.tachi;
  return provider?.isTachi ? provider : null;
}

export function waitForTachi(timeoutMs = 2500): Promise<TachiProvider | null> {
  const existing = getTachi();
  if (existing) return Promise.resolve(existing);
  if (typeof window === "undefined") return Promise.resolve(null);

  return new Promise((resolve) => {
    const finish = (provider: TachiProvider | null) => {
      window.clearInterval(poll);
      window.clearTimeout(timer);
      window.removeEventListener("tachi#initialized", onReady);
      resolve(provider);
    };
    const onReady = () => {
      const provider = getTachi();
      if (provider) finish(provider);
    };
    window.addEventListener("tachi#initialized", onReady);
    const poll = window.setInterval(onReady, 100);
    const timer = window.setTimeout(() => finish(getTachi()), timeoutMs);
  });
}

export async function connectTaurus(): Promise<{ provider: TachiProvider; account: TachiAccount }> {
  const provider = (await waitForTachi()) ?? getTachi();
  if (!provider) {
    throw new Error(`Taurus Vault not detected. Install it from ${TAURUS_EXTENSION_URL}, then reload.`);
  }
  const connected = await provider.connect();
  if (connected && connected.accepted === false) {
    throw new Error("Connection rejected in Taurus Vault.");
  }
  const info = await provider.getAccountInfo();
  const pubKey = info.publicKeyHex.slice(-64);
  return {
    provider,
    account: {
      btcAddress: info.address,
      pubKey,
      network: (info.network ?? "signet").replace(/^tachi-/, "").replace(/-\d+$/, "") || "signet",
    },
  };
}

async function signCall(functionName: "topUp" | "setAgentCaps" | "buy", args: readonly unknown[]) {
  const { provider, account } = await connectTaurus();
  const data = encodeFunctionData({
    abi: VAULT_ABI,
    functionName,
    args: args as never,
  });
  const network = account.network.includes("signet") ? "signet" : account.network;
  const signed = await provider.signEvmTx({
    network,
    type: "call",
    to: CONTRACT_ADDRESS,
    data,
    gasLimit: "300000",
    gasPrice: "1",
    broadcast: true,
  });
  if (signed.broadcast && signed.broadcast.code !== 0) {
    throw new Error(signed.broadcast.log || `Taurus broadcast rejected (code ${signed.broadcast.code}).`);
  }
  if (!signed.txHash) throw new Error("Taurus did not return a transaction hash.");
  return { txHash: signed.txHash.replace(/^0x/, ""), account };
}

export function topUpWithTaurus(agentId: number, sats: number) {
  return signCall("topUp", [BigInt(agentId), BigInt(sats)]);
}

export function setCapsWithTaurus(agentId: number, perBuy: number, perDay: number) {
  return signCall("setAgentCaps", [BigInt(agentId), BigInt(perBuy), BigInt(perDay)]);
}

export function buyWithTaurus(agentId: number, productId: number) {
  return signCall("buy", [BigInt(agentId), BigInt(productId)]);
}

export function pubKeyToHint(pubKey: string): string {
  return pubKey;
}
