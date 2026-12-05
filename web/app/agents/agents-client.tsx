"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  connectXverse,
  getWalletNetwork,
  isXverseInstalled,
  signMessageXverse,
  type XverseConnection,
} from "@tachibtc/taurus-wallet-aggregator/browser";
import { OWNER_BITCOIN_ADDRESS } from "@/lib/policy";
import { capUpdateMessage, topUpMessage } from "@/lib/capMessage";

type Props = {
  agentId: number;
  agentName: string;
  capTokens: number;
  dailyCapTokens: number;
};

const SIGNET = getWalletNetwork("signet");

/**
 * Agents controls use the Taurus browser path (Xverse on Signet + BIP-322),
 * not MetaMask / Phantom ethereum providers.
 */
export function AgentsClient({ agentId, agentName, capTokens: initialCap, dailyCapTokens: initialDaily }: Props) {
  const router = useRouter();
  const [connection, setConnection] = useState<XverseConnection | null>(null);
  const [capTokens, setCapTokens] = useState(String(initialCap));
  const [dailyCapTokens, setDailyCapTokens] = useState(String(initialDaily));
  const [topUpSats, setTopUpSats] = useState("5000");
  const [busy, setBusy] = useState<"cap" | "topup" | "connect" | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);

  const connectedAddress = connection?.paymentAddress ?? null;
  const isOwner = useMemo(
    () => connectedAddress?.toLowerCase() === OWNER_BITCOIN_ADDRESS.toLowerCase(),
    [connectedAddress],
  );

  useEffect(() => {
    setCapTokens(String(initialCap));
    setDailyCapTokens(String(initialDaily));
    setNote(null);
    setTxHash(null);
  }, [agentId, initialCap, initialDaily]);

  async function connectWallet(): Promise<XverseConnection | null> {
    setBusy("connect");
    setNote(null);
    try {
      if (!isXverseInstalled()) {
        setNote("Install the Xverse extension (Tachi / Taurus Signet Bitcoin wallet), then connect again.");
        return null;
      }
      const next = await connectXverse(SIGNET);
      setConnection(next);
      setNote(null);
      return next;
    } catch (error) {
      setNote(error instanceof Error ? error.message : "Could not connect the Bitcoin wallet.");
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function ensureConnected(): Promise<XverseConnection | null> {
    if (connection) return connection;
    return connectWallet();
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
      const session = await ensureConnected();
      if (!session) return;
      const issuedAt = new Date().toISOString();
      const message = capUpdateMessage(agentId, perBuy, perDay, issuedAt);
      const signed = await signMessageXverse(message, session.paymentAddress, SIGNET);
      const response = await fetch("/api/cap", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          agentId,
          capTokens: perBuy,
          dailyCapTokens: perDay,
          address: session.paymentAddress,
          signature: signed.signature,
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
      const session = await ensureConnected();
      if (!session) return;
      const issuedAt = new Date().toISOString();
      const message = topUpMessage(agentId, sats, issuedAt);
      const signed = await signMessageXverse(message, session.paymentAddress, SIGNET);
      const response = await fetch("/api/topup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          agentId,
          sats,
          address: session.paymentAddress,
          signature: signed.signature,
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
              Demo rate: claim N sats, mint N tokens. Connect a Signet Bitcoin wallet (Xverse / Taurus) — not MetaMask.
              Any signed wallet can top up; only the owner can change caps.
            </p>
          </div>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void connectWallet()}
            className="rounded-full border border-white/20 px-4 py-2 text-sm disabled:opacity-50"
          >
            {busy === "connect" ? "Connecting…" : connectedAddress ? "Wallet connected" : "Connect Taurus wallet"}
          </button>
        </div>

        <p className="mt-4 break-all font-mono text-[11px] text-[#8d8274]">
          Connected: {connectedAddress ?? "not connected"}
        </p>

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
          Sign with the owner Bitcoin wallet to raise {agentName}&apos;s ceilings. Other Signet wallets are rejected.
        </p>

        <p className={`mt-2 text-sm ${isOwner ? "text-[#d7ffe4]" : "text-[#d9d0c3]"}`}>
          {isOwner
            ? "Owner Bitcoin address matched. A signed update can go through."
            : "Any other Bitcoin wallet can try. Cap updates stay owner-only."}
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
