"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { evmAddressFromPubKey } from "@tachibtc/tachi-sdk-ts";
import { ACCOUNT_ADDRESS } from "@/lib/policy";
import {
  connectTaurus,
  setCapsWithTaurus,
  TAURUS_EXTENSION_URL,
  topUpWithTaurus,
  type TachiAccount,
} from "@/lib/taurusBrowser";

type Props = {
  agentId: number;
  agentName: string;
  capTokens: number;
  dailyCapTokens: number;
};

/**
 * Agents controls talk to the Taurus Vault extension via `window.tachi`
 * (same provider Remix IDE uses). Not MetaMask / Phantom / Xverse.
 */
export function AgentsClient({ agentId, agentName, capTokens: initialCap, dailyCapTokens: initialDaily }: Props) {
  const router = useRouter();
  const [account, setAccount] = useState<TachiAccount | null>(null);
  const [capTokens, setCapTokens] = useState(String(initialCap));
  const [dailyCapTokens, setDailyCapTokens] = useState(String(initialDaily));
  const [topUpSats, setTopUpSats] = useState("5000");
  const [busy, setBusy] = useState<"cap" | "topup" | "connect" | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);

  const evmAddress = useMemo(() => {
    if (!account?.pubKey) return null;
    try {
      return evmAddressFromPubKey(account.pubKey);
    } catch {
      return null;
    }
  }, [account?.pubKey]);

  const isOwner = useMemo(
    () => evmAddress?.toLowerCase() === ACCOUNT_ADDRESS.toLowerCase(),
    [evmAddress],
  );

  useEffect(() => {
    setCapTokens(String(initialCap));
    setDailyCapTokens(String(initialDaily));
    setNote(null);
    setTxHash(null);
  }, [agentId, initialCap, initialDaily]);

  async function connectWallet() {
    setBusy("connect");
    setNote(null);
    try {
      const session = await connectTaurus();
      setAccount(session.account);
      setNote(`Connected ${session.account.btcAddress}`);
      return session.account;
    } catch (error) {
      setNote(error instanceof Error ? error.message : "Could not connect Taurus Vault.");
      return null;
    } finally {
      setBusy(null);
    }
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
      if (!account) {
        const connected = await connectWallet();
        if (!connected) return;
      }
      setNote("Approve setAgentCaps in Taurus Vault…");
      const sent = await setCapsWithTaurus(agentId, perBuy, perDay);
      setAccount(sent.account);
      setTxHash(sent.txHash);
      setNote(`${agentName} ceilings updated on Tachi.`);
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
      if (!account) {
        const connected = await connectWallet();
        if (!connected) return;
      }
      setNote("Approve topUp in Taurus Vault…");
      const sent = await topUpWithTaurus(agentId, sats);
      setAccount(sent.account);
      setTxHash(sent.txHash);
      setNote(`Credited ${sats.toLocaleString()} tokens to ${agentName}.`);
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
              Demo rate: claim N sats, mint N tokens. Uses the{" "}
              <a className="underline" href={TAURUS_EXTENSION_URL} target="_blank" rel="noreferrer">
                Taurus Vault
              </a>{" "}
              extension (`window.tachi`) — not MetaMask or Xverse. Any connected Taurus wallet can top up; only the
              contract owner can change caps.
            </p>
          </div>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void connectWallet()}
            className="rounded-full border border-white/20 px-4 py-2 text-sm disabled:opacity-50"
          >
            {busy === "connect" ? "Connecting…" : account ? "Taurus connected" : "Connect Taurus Vault"}
          </button>
        </div>

        <p className="mt-4 break-all font-mono text-[11px] text-[#8d8274]">
          BTC: {account?.btcAddress ?? "not connected"}
        </p>
        <p className="mt-1 break-all font-mono text-[11px] text-[#8d8274]">EVM: {evmAddress ?? "—"}</p>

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
          {busy === "topup" ? "Waiting for Taurus…" : `Top up ${agentName}`}
        </button>
      </section>

      <section className="rounded-[28px] border border-white/10 px-5 py-5">
        <p className="text-sm text-[#b7aa9a]">Owner-only rewrite</p>
        <p className="mt-1 text-sm text-[#d9d0c3]">
          Approve setAgentCaps in Taurus. The contract only accepts the owner key — other wallets revert on-chain.
        </p>

        <p className={`mt-2 text-sm ${isOwner ? "text-[#d7ffe4]" : "text-[#d9d0c3]"}`}>
          {isOwner
            ? "Owner EVM address matched. Cap update can succeed."
            : "Connected wallet is not the contract owner. Cap update should revert."}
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
          {busy === "cap" ? "Waiting for Taurus…" : `Update ${agentName} caps`}
        </button>
      </section>

      {note ? <p className="px-1 text-sm text-[#d9d0c3]">{note}</p> : null}
      {txHash ? (
        <p className="break-all px-1 font-mono text-[11px] text-[#8d8274]">
          Broadcast:{" "}
          <a className="underline" href={`https://signet.tachibtcscan.com/tx/${txHash}`} target="_blank" rel="noreferrer">
            {txHash}
          </a>
        </p>
      ) : null}
    </>
  );
}
