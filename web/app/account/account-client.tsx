"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { custom, createWalletClient } from "viem";
import { ACCOUNT_ADDRESS } from "@/lib/policy";
import { capUpdateMessage } from "@/lib/capMessage";
import type { AccountSnapshot } from "@/lib/chain";

declare global {
  interface Window {
    ethereum?: {
      request(args: { method: string; params?: unknown[] | object }): Promise<unknown>;
    };
  }
}

export function AccountClient({ account }: { account: AccountSnapshot }) {
  const router = useRouter();
  const [connectedAddress, setConnectedAddress] = useState<string | null>(null);
  const [capTokens, setCapTokens] = useState(String(account.capTokens));
  const [dailyCapTokens, setDailyCapTokens] = useState(String(account.dailyCapTokens));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);
  const isOwner = useMemo(
    () => connectedAddress?.toLowerCase() === ACCOUNT_ADDRESS.toLowerCase(),
    [connectedAddress],
  );

  async function connectWallet() {
    if (!window.ethereum) {
      setNote("No browser wallet found. Open this page with a wallet extension if you want to try cap updates.");
      return;
    }
    const accounts = (await window.ethereum.request({ method: "eth_requestAccounts" })) as string[];
    setConnectedAddress(accounts[0] ?? null);
    setNote(null);
  }

  async function updateCaps() {
    if (!window.ethereum) {
      setNote("No browser wallet found.");
      return;
    }
    const perBuy = Number(capTokens);
    const perDay = Number(dailyCapTokens);
    if (!Number.isInteger(perBuy) || perBuy <= 0 || !Number.isInteger(perDay) || perDay <= 0) {
      setNote("Both caps must be positive whole numbers.");
      return;
    }
    if (perDay < perBuy) {
      setNote("Daily cap must be greater than or equal to the per-buy cap.");
      return;
    }

    setBusy(true);
    setNote(null);
    setTxHash(null);
    try {
      const wallet = createWalletClient({ transport: custom(window.ethereum) });
      const accounts = (await wallet.getAddresses()) as readonly `0x${string}`[];
      const address = accounts[0];
      if (!address) {
        setNote("Connect a wallet first.");
        return;
      }
      setConnectedAddress(address);
      const issuedAt = new Date().toISOString();
      const message = capUpdateMessage(perBuy, perDay, issuedAt);
      const signature = await wallet.signMessage({ account: address, message });
      const response = await fetch("/api/cap", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          capTokens: perBuy,
          dailyCapTokens: perDay,
          address,
          signature,
          issuedAt,
        }),
      });
      const body = (await response.json()) as {
        message?: string;
        txHash?: string;
        explorer?: string;
      };
      setNote(body.message ?? (response.ok ? "Caps updated." : `HTTP ${response.status}`));
      if (body.txHash) setTxHash(body.txHash);
      router.refresh();
    } catch (error) {
      setNote(error instanceof Error ? error.message : "Cap update failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-8 rounded-[28px] border border-white/10 px-5 py-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm text-[#b7aa9a]">Cap controls</p>
          <p className="mt-1 text-sm text-[#d9d0c3]">
            Connect a wallet and sign. Only the owner address can submit a successful cap update.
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

      <p className="mt-4 break-all font-mono text-[11px] text-[#8d8274]">
        Connected: {connectedAddress ?? "not connected"}
      </p>
      <p className={`mt-2 text-sm ${isOwner ? "text-[#d7ffe4]" : "text-[#d9d0c3]"}`}>
        {isOwner ? "This wallet matches the owner address." : "A non-owner wallet can try, but the update will be rejected."}
      </p>
      <p className="mt-2 text-sm text-[#8d8274]">
        The owner wallet here must match Tachi's owner address exactly, not just the raw BTC key in another format.
      </p>

      <div className="mt-5 grid gap-3 md:grid-cols-2">
        <label className="block">
          <span className="text-sm text-[#b7aa9a]">Per-buy cap</span>
          <input
            value={capTokens}
            onChange={(event) => setCapTokens(event.target.value)}
            className="mt-2 w-full rounded-2xl border border-white/15 bg-black/20 px-4 py-3 outline-none"
            inputMode="numeric"
          />
        </label>
        <label className="block">
          <span className="text-sm text-[#b7aa9a]">Daily cap</span>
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
        disabled={busy}
        onClick={() => void updateCaps()}
        className="mt-4 rounded-full bg-[#e8a84a] px-5 py-2 text-sm font-medium text-[#14120e] disabled:opacity-50"
      >
        {busy ? "Updating…" : "Update caps"}
      </button>

      {note ? <p className="mt-4 text-sm text-[#d9d0c3]">{note}</p> : null}
      {txHash ? (
        <p className="mt-2 break-all font-mono text-[11px] text-[#8d8274]">
          Broadcast: {txHash}
        </p>
      ) : null}
    </section>
  );
}
