"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { custom, createWalletClient } from "viem";
import { ACCOUNT_ADDRESS } from "@/lib/policy";
import { capUpdateMessage, topUpMessage } from "@/lib/capMessage";

declare global {
  interface Window {
    ethereum?: {
      request(args: { method: string; params?: unknown[] | object }): Promise<unknown>;
    };
  }
}

type Props = {
  agentId: number;
  agentName: string;
  capTokens: number;
  dailyCapTokens: number;
};

export function AgentsClient({ agentId, agentName, capTokens: initialCap, dailyCapTokens: initialDaily }: Props) {
  const router = useRouter();
  const [connectedAddress, setConnectedAddress] = useState<string | null>(null);
  const [capTokens, setCapTokens] = useState(String(initialCap));
  const [dailyCapTokens, setDailyCapTokens] = useState(String(initialDaily));
  const [topUpSats, setTopUpSats] = useState("5000");
  const [busy, setBusy] = useState<"cap" | "topup" | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);
  const isOwner = useMemo(
    () => connectedAddress?.toLowerCase() === ACCOUNT_ADDRESS.toLowerCase(),
    [connectedAddress],
  );

  useEffect(() => {
    setCapTokens(String(initialCap));
    setDailyCapTokens(String(initialDaily));
    setNote(null);
    setTxHash(null);
  }, [agentId, initialCap, initialDaily]);

  async function connectWallet() {
    if (!window.ethereum) {
      setNote("No browser wallet found. Install one if you want to try changing the caps or topping up.");
      return;
    }
    const accounts = (await window.ethereum.request({ method: "eth_requestAccounts" })) as string[];
    setConnectedAddress(accounts[0] ?? null);
    setNote(null);
  }

  async function ensureWallet() {
    if (!window.ethereum) {
      setNote("No browser wallet found.");
      return null;
    }
    const wallet = createWalletClient({ transport: custom(window.ethereum) });
    const accounts = (await wallet.getAddresses()) as readonly `0x${string}`[];
    const address = accounts[0];
    if (!address) {
      setNote("Connect a wallet first.");
      return null;
    }
    setConnectedAddress(address);
    return { wallet, address };
  }

  async function updateCaps() {
    const perBuy = Number(capTokens);
    const perDay = Number(dailyCapTokens);
    if (!Number.isInteger(perBuy) || perBuy <= 0 || !Number.isInteger(perDay) || perDay <= 0) {
      setNote("Both ceilings need positive whole numbers.");
      return;
    }
    if (perDay < perBuy) {
      setNote("The daily ceiling has to be at least as high as the per-buy ceiling.");
      return;
    }

    setBusy("cap");
    setNote(null);
    setTxHash(null);
    try {
      const session = await ensureWallet();
      if (!session) return;
      const issuedAt = new Date().toISOString();
      const message = capUpdateMessage(agentId, perBuy, perDay, issuedAt);
      const signature = await session.wallet.signMessage({ account: session.address, message });
      const response = await fetch("/api/cap", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          agentId,
          capTokens: perBuy,
          dailyCapTokens: perDay,
          address: session.address,
          signature,
          issuedAt,
        }),
      });
      const body = (await response.json()) as { message?: string; txHash?: string };
      setNote(body.message ?? (response.ok ? `${agentName} ceilings updated on Tachi.` : `HTTP ${response.status}`));
      if (body.txHash) setTxHash(body.txHash);
      router.refresh();
    } catch (error) {
      setNote(error instanceof Error ? error.message : "The cap update failed.");
    } finally {
      setBusy(null);
    }
  }

  async function topUp() {
    const sats = Number(topUpSats);
    if (!Number.isInteger(sats) || sats <= 0) {
      setNote("Top-up needs a positive whole number of sats.");
      return;
    }

    setBusy("topup");
    setNote(null);
    setTxHash(null);
    try {
      const session = await ensureWallet();
      if (!session) return;
      const issuedAt = new Date().toISOString();
      const message = topUpMessage(agentId, sats, issuedAt);
      const signature = await session.wallet.signMessage({ account: session.address, message });
      const response = await fetch("/api/topup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          agentId,
          sats,
          address: session.address,
          signature,
          issuedAt,
        }),
      });
      const body = (await response.json()) as { message?: string; txHash?: string; tokens?: number };
      setNote(
        body.message ??
          (response.ok
            ? `Credited ${body.tokens?.toLocaleString() ?? sats.toLocaleString()} tokens to ${agentName}.`
            : `HTTP ${response.status}`),
      );
      if (body.txHash) setTxHash(body.txHash);
      router.refresh();
    } catch (error) {
      setNote(error instanceof Error ? error.message : "The top-up failed.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <section className="rounded-[28px] border border-white/10 px-5 py-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm text-[#b7aa9a]">Top up {agentName}</p>
            <p className="mt-1 text-sm text-[#d9d0c3]">
              Demo rate: claim N sats, mint N tokens onto this agent. Any connected wallet can top up; only the owner can
              change caps.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void connectWallet()}
            className="rounded-full border border-white/20 px-4 py-2 text-sm"
          >
            {connectedAddress ? "Wallet connected" : "Connect wallet"}
          </button>
        </div>

        <label className="mt-5 block">
          <span className="text-sm text-[#b7aa9a]">Sats to claim</span>
          <input
            value={topUpSats}
            onChange={(event) => setTopUpSats(event.target.value)}
            className="mt-2 w-full rounded-2xl border border-white/15 bg-black/20 px-4 py-3 outline-none"
            inputMode="numeric"
          />
        </label>
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void topUp()}
          className="mt-4 rounded-full bg-[#e8a84a] px-5 py-2 text-sm font-medium text-[#14120e] disabled:opacity-50"
        >
          {busy === "topup" ? "Broadcasting…" : `Top up ${agentName}`}
        </button>
      </section>

      <section className="rounded-[28px] border border-white/10 px-5 py-5">
        <p className="text-sm text-[#b7aa9a]">Owner-only rewrite</p>
        <p className="mt-1 text-sm text-[#d9d0c3]">
          Connect a wallet and try to raise {agentName}&apos;s ceilings. Only the owner can land the update.
        </p>

        <p className="mt-4 break-all font-mono text-[11px] text-[#8d8274]">
          Connected: {connectedAddress ?? "not connected"}
        </p>
        <p className={`mt-2 text-sm ${isOwner ? "text-[#d7ffe4]" : "text-[#d9d0c3]"}`}>
          {isOwner
            ? "Owner matched. A signed update can go through."
            : "Any other wallet can try. The contract will refuse it."}
        </p>

        <div className="mt-5 grid gap-3 md:grid-cols-2">
          <label className="block">
            <span className="text-sm text-[#b7aa9a]">Per-buy ceiling</span>
            <input
              value={capTokens}
              onChange={(event) => setCapTokens(event.target.value)}
              className="mt-2 w-full rounded-2xl border border-white/15 bg-black/20 px-4 py-3 outline-none"
              inputMode="numeric"
            />
          </label>
          <label className="block">
            <span className="text-sm text-[#b7aa9a]">Daily ceiling</span>
            <input
              value={dailyCapTokens}
              onChange={(event) => setDailyCapTokens(event.target.value)}
              className="mt-2 w-full rounded-2xl border border-white/15 bg-black/20 px-4 py-3 outline-none"
              inputMode="numeric"
            />
          </label>
        </div>

        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void updateCaps()}
          className="mt-4 rounded-full bg-[#e8a84a] px-5 py-2 text-sm font-medium text-[#14120e] disabled:opacity-50"
        >
          {busy === "cap" ? "Broadcasting…" : `Update ${agentName} caps`}
        </button>
      </section>

      {note ? <p className="px-1 text-sm text-[#d9d0c3]">{note}</p> : null}
      {txHash ? (
        <p className="break-all px-1 font-mono text-[11px] text-[#8d8274]">Broadcast: {txHash}</p>
      ) : null}
    </>
  );
}
