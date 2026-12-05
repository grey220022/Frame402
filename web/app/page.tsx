"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AGENTS, type AgentProfile } from "@/lib/agents";
import { LISTINGS, type Modality } from "@/lib/market";
import { MAX_PER_BUY_TOKENS } from "@/lib/policy";
import { buyWithTaurus, TAURUS_EXTENSION_URL } from "@/lib/taurusBrowser";

type QuoteRow = { id: string; name: string; model: string; modality: Modality; priceTokens: number };

type PaymentRequired = {
  agentId: number;
  capTokens: number;
  balanceTokens: number;
  considered: QuoteRow[];
  accepts: Array<{
    listingId: string;
    provider: string;
    model: string;
    modality: Modality;
    maxAmountRequired: string;
    agentId: number;
  }>;
};

type Media = {
  modality: Modality;
  provider: string;
  model: string;
  mock: true;
  prompt: string;
  frames: string[];
  durationMs: number;
};

type Step = { tone: "info" | "ok" | "stop"; text: string; href?: string };

type Settlement = {
  txHash: string;
  explorer: string;
  phase: "broadcast" | "confirmed" | "reverted";
  priceTokens?: number;
  agentId?: number;
  reason?: string;
};

type AgentLive = {
  balanceTokens: number;
  capTokens: number;
  dailyCapTokens: number;
};

function encodeTx(txHash: string) {
  const bytes = new TextEncoder().encode(JSON.stringify({ txHash }));
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

export default function HomePage() {
  const [modality, setModality] = useState<Modality>("image");
  const [agentId, setAgentId] = useState(AGENTS[1]?.id ?? 1);
  const [selectedListingId, setSelectedListingId] = useState<string | null>(null);
  const [prompt, setPrompt] = useState("A red paper boat crossing a night market, rain on the lanterns");
  const [listings, setListings] = useState<QuoteRow[]>([]);
  const [agentLive, setAgentLive] = useState<AgentLive | null>(null);
  const [steps, setSteps] = useState<Step[]>([]);
  const [media, setMedia] = useState<Media | null>(null);
  const [frame, setFrame] = useState(0);
  const [busy, setBusy] = useState(false);
  const [settlement, setSettlement] = useState<Settlement | null>(null);

  const selectedAgent = useMemo(() => AGENTS.find((agent) => agent.id === agentId) as AgentProfile, [agentId]);
  const capTokens = agentLive?.capTokens ?? MAX_PER_BUY_TOKENS;
  const visible = useMemo(
    () => listings.filter((listing) => listing.modality === modality).sort((a, b) => a.priceTokens - b.priceTokens),
    [listings, modality],
  );

  useEffect(() => {
    void fetch("/api/marketplace")
      .then((response) => response.json())
      .then((body: { listings: QuoteRow[] }) => {
        setListings(body.listings);
      });
  }, []);

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/agent?id=${agentId}`)
      .then((response) => response.json())
      .then((body: AgentLive & { error?: string }) => {
        if (cancelled || body.error) return;
        setAgentLive({
          balanceTokens: body.balanceTokens,
          capTokens: body.capTokens,
          dailyCapTokens: body.dailyCapTokens,
        });
      })
      .catch(() => {
        if (!cancelled) setAgentLive(null);
      });
    return () => {
      cancelled = true;
    };
  }, [agentId]);

  useEffect(() => {
    if (!media || media.modality !== "video" || media.frames.length < 2) return;
    const timer = window.setInterval(() => {
      setFrame((current) => (current + 1) % media.frames.length);
    }, media.durationMs);
    return () => window.clearInterval(timer);
  }, [media]);

  async function run() {
    const listingId = selectedListingId ?? undefined;
    setBusy(true);
    setMedia(null);
    setFrame(0);
    setSettlement(null);
    const next: Step[] = [
      {
        tone: "info",
        text: listingId
          ? `${selectedAgent.name} will buy the selected provider.`
          : `${selectedAgent.name} will pick the cheapest ${modality === "image" ? "text-to-image" : "text-to-video"} provider.`,
      },
    ];
    setSteps(next);

    const payload = JSON.stringify({ prompt, modality, listingId, agentId });
    const quoted = await fetch("/api/generate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: payload,
    });
    const quote = (await quoted.json()) as PaymentRequired & { error?: string };
    if (quoted.status !== 402 || !quote.accepts?.[0]) {
      setSteps([...next, { tone: "stop", text: quote.error ?? "The marketplace did not quote." }]);
      setBusy(false);
      return;
    }

    const offer = quote.accepts[0];
    const price = Number(offer.maxAmountRequired);
    const cheapest = [...quote.considered].sort((a, b) => a.priceTokens - b.priceTokens)[0];
    setSteps([
      ...next,
      {
        tone: "info",
        text: listingId
          ? `Selected ${offer.provider} at ${price.toLocaleString()} tokens (cheapest would be ${cheapest.name} at ${cheapest.priceTokens.toLocaleString()}).`
          : `Cheapest is ${cheapest.name} at ${cheapest.priceTokens.toLocaleString()} tokens. Paying that quote.`,
      },
      {
        tone: "info",
        text: `402 Payment Required. Approve buy(${agentId}, product) in Taurus Vault for ${selectedAgent.name}.`,
      },
    ]);

    const listing = LISTINGS.find((item) => item.id === offer.listingId);
    if (!listing) {
      setSteps((current) => [...current, { tone: "stop", text: "Unknown listing." }]);
      setBusy(false);
      return;
    }

    let payTxHash = "";
    let explorer = "";
    try {
      const sent = await buyWithTaurus(agentId, listing.productId);
      payTxHash = sent.txHash;
      explorer = `https://signet.tachibtcscan.com/tx/${payTxHash}`;
      setSettlement({ txHash: payTxHash, explorer, phase: "broadcast", agentId });
      setSteps((current) => [
        ...current,
        {
          tone: "info",
          text: `Broadcast ${payTxHash}. The provider is reading that transaction from the chain.`,
          href: explorer,
        },
      ]);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Taurus did not broadcast buy().";
      const overCap = /OverCap|OverDailyCap|Poor|reverted|Forbidden/i.test(message);
      setSteps((current) => [
        ...current,
        {
          tone: "stop",
          text: overCap
            ? message
            : `${message} Install/open Taurus Vault: ${TAURUS_EXTENSION_URL}`,
        },
      ]);
      setBusy(false);
      return;
    }

    type PaidBody = {
      error?: string;
      message?: string;
      media?: Media;
      provider?: string;
      priceTokens?: number;
      explorer?: string;
      txHash?: string;
      agentId?: number;
    };

    let paid: Response | null = null;
    let result: PaidBody = {};
    for (let attempt = 0; attempt < 8; attempt++) {
      paid = await fetch("/api/generate", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-payment": encodeTx(payTxHash),
        },
        body: payload,
      });
      result = (await paid.json()) as PaidBody;
      const pending =
        paid.status === 402 &&
        /not in a block|No transaction with that hash|did not return a receipt/i.test(
          result.message ?? result.error ?? "",
        );
      if (!pending) break;
      setSteps((current) => [
        ...current.filter((step) => !step.text.startsWith("Waiting for receipt")),
        {
          tone: "info",
          text: `Waiting for receipt on signet… (${attempt + 1}/8)`,
          href: explorer,
        },
      ]);
      await new Promise((resolve) => window.setTimeout(resolve, 1500));
    }

    if (!paid) {
      setSteps((current) => [...current, { tone: "stop", text: "Payment verification did not run." }]);
      setBusy(false);
      return;
    }

    if (paid.status === 403 || result.error === "OverCap" || result.error === "Poor") {
      setSettlement({
        txHash: result.txHash ?? payTxHash,
        explorer: result.explorer ?? explorer,
        phase: "reverted",
        agentId,
        priceTokens: price,
        reason: result.error,
      });
      setSteps((current) => [
        ...current,
        {
          tone: "stop",
          text:
            result.message ??
            `Rejected. ${price.toLocaleString()} tokens is over ${selectedAgent.name}'s ${capTokens.toLocaleString()} token cap.`,
          href: result.explorer ?? explorer,
        },
      ]);
      setBusy(false);
      return;
    }

    if (!paid.ok || !result.media) {
      setSteps((current) => [
        ...current,
        {
          tone: "stop",
          text: result.message ?? result.error ?? "Payment failed.",
          href: result.explorer ?? explorer,
        },
      ]);
      setBusy(false);
      return;
    }

    setMedia(result.media);
    setFrame(0);
    setSettlement({
      txHash: result.txHash ?? payTxHash,
      explorer: result.explorer ?? explorer,
      phase: "confirmed",
      priceTokens: result.priceTokens,
      agentId: result.agentId ?? agentId,
    });
    setSteps((current) => [
      ...current,
      {
        tone: "ok",
        text: `Receipt confirmed. ${selectedAgent.name} paid ${result.priceTokens?.toLocaleString()} tokens via ${result.provider ?? result.media?.provider}.`,
        href: result.explorer,
      },
    ]);
    setAgentLive((current) =>
      current && result.priceTokens
        ? { ...current, balanceTokens: Math.max(0, current.balanceTokens - result.priceTokens) }
        : current,
    );
    setBusy(false);
  }

  return (
    <main className="mx-auto grid max-w-6xl gap-8 px-5 py-10 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:px-8">
      <section>
        <div className="flex items-center justify-between gap-4">
          <p className="font-mono text-xs tracking-[0.22em] text-[#e8a84a]">FRAME402 · TACHI SIGNET</p>
          <Link href="/agents" className="text-sm underline">
            Agents
          </Link>
        </div>
        <h1 className="mt-3 font-serif text-5xl leading-none">Buy a frame. Keep the cap.</h1>
        <p className="mt-4 max-w-xl text-[#d9d0c3]">
          Pick an agent, then text to image or text to video. Leave providers unselected to buy the cheapest quote, or
          tap one to pin it. buy() always broadcasts on Tachi signet — even when the cap reverts.
        </p>

        <p className="mt-8 text-sm text-[#b7aa9a]">Paying agent</p>
        <div className="mt-2 flex flex-wrap gap-2" role="tablist" aria-label="Paying agent">
          {AGENTS.map((agent) => (
            <button
              key={agent.id}
              type="button"
              role="tab"
              aria-selected={agentId === agent.id}
              onClick={() => {
                setAgentId(agent.id);
                setMedia(null);
                setSteps([]);
              }}
              className={`rounded-full px-4 py-2 text-sm ${
                agentId === agent.id ? "bg-[#f4efe6] text-[#14120e]" : "border border-white/20 text-[#f4efe6]"
              }`}
            >
              {agent.name}
            </button>
          ))}
        </div>
        <p className="mt-3 text-sm text-[#d9d0c3]">
          {selectedAgent.blurb}
          {agentLive
            ? ` · ${agentLive.balanceTokens.toLocaleString()} tokens · per-buy ${agentLive.capTokens.toLocaleString()}`
            : ""}
        </p>

        <div className="mt-6 flex gap-2" role="tablist" aria-label="Generation type">
          {(
            [
              ["image", "Text to image"],
              ["video", "Text to video"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={modality === value}
              onClick={() => {
                setModality(value);
                setSelectedListingId(null);
                setMedia(null);
                setSteps([]);
              }}
              className={`rounded-full px-4 py-2 text-sm ${
                modality === value ? "bg-[#f4efe6] text-[#14120e]" : "border border-white/20 text-[#f4efe6]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <label className="mt-6 block text-sm text-[#b7aa9a]" htmlFor="prompt">
          Prompt
        </label>
        <textarea
          id="prompt"
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          rows={4}
          className="mt-2 w-full resize-none rounded-2xl border border-white/15 bg-black/20 px-4 py-3 outline-none"
        />

        <div className="mt-4 flex flex-wrap gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => void run()}
            className="rounded-full bg-[#e8a84a] px-5 py-2 text-sm font-medium text-[#14120e] disabled:opacity-50"
          >
            {busy ? "Working…" : modality === "image" ? "Generate image" : "Generate video"}
          </button>
          {selectedListingId ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => setSelectedListingId(null)}
              className="rounded-full border border-white/20 px-5 py-2 text-sm"
            >
              Clear provider (use cheapest)
            </button>
          ) : null}
        </div>

        <ul className="mt-8 space-y-2" role="listbox" aria-label="Providers">
          {visible.map((listing) => {
            const over = listing.priceTokens > capTokens;
            const cheapest = visible[0]?.id === listing.id;
            const selected = selectedListingId === listing.id;
            return (
              <li key={listing.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => setSelectedListingId((current) => (current === listing.id ? null : listing.id))}
                  className={`flex w-full items-center justify-between rounded-2xl border px-4 py-3 text-left ${
                    selected ? "border-[#e8a84a] bg-[#e8a84a]/10" : "border-white/10"
                  }`}
                >
                  <div>
                    <div className="text-sm">
                      {listing.name}
                      {cheapest ? <span className="ml-2 text-[#e8a84a]">cheapest</span> : null}
                      {selected ? <span className="ml-2 text-[#e8a84a]">selected</span> : null}
                    </div>
                    <div className="font-mono text-xs text-[#b7aa9a]">{listing.model}</div>
                  </div>
                  <div className={over ? "text-[#ffb4a8]" : "text-[#f4efe6]"}>
                    {listing.priceTokens.toLocaleString()} tokens
                    {over ? " · over cap" : ""}
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="flex flex-col gap-4">
        {settlement ? (
          <div
            className={`rounded-[28px] border p-5 ${
              settlement.phase === "reverted"
                ? "border-[#ffb4a8]/70 bg-[#ffb4a8]/10"
                : "border-[#e8a84a]/70 bg-[#e8a84a]/10"
            }`}
          >
            <p
              className={`font-mono text-xs tracking-[0.18em] ${
                settlement.phase === "reverted" ? "text-[#ffb4a8]" : "text-[#e8a84a]"
              }`}
            >
              {settlement.phase === "confirmed"
                ? "RECEIPT CONFIRMED"
                : settlement.phase === "reverted"
                  ? "RECEIPT REVERTED"
                  : "JUST BROADCAST"}
            </p>
            <p className="mt-3 break-all font-mono text-sm leading-6">{settlement.txHash}</p>
            <a
              href={settlement.explorer}
              target="_blank"
              rel="noreferrer"
              className={`mt-4 inline-flex rounded-full px-4 py-2 text-sm font-medium ${
                settlement.phase === "reverted"
                  ? "bg-[#ffb4a8] text-[#14120e]"
                  : "bg-[#e8a84a] text-[#14120e]"
              }`}
            >
              Open this transaction
            </a>
            <p className="mt-3 text-sm text-[#d9d0c3]">
              {settlement.phase === "confirmed"
                ? `Agent ${settlement.agentId} paid ${settlement.priceTokens?.toLocaleString()} tokens. A second generate with the same transaction is rejected.`
                : settlement.phase === "reverted"
                  ? `On-chain revert${settlement.reason ? ` (${settlement.reason})` : ""}. Balance unchanged — open the explorer to show the failed call.`
                  : "This is the transaction just sent to Tachi signet. The image waits for its receipt."}
            </p>
          </div>
        ) : null}
        <div className="overflow-hidden rounded-[28px] bg-[#f4efe6] text-[#14120e] min-h-[320px]">
          {media ? (
            <div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={media.frames[frame] ?? media.frames[0]} alt={media.prompt} className="block w-full" />
              <div className="flex items-center justify-between px-5 py-4 text-sm">
                <span>{media.provider}</span>
                <span className="font-mono text-xs">{media.modality === "video" ? "video mock" : "still mock"}</span>
              </div>
            </div>
          ) : (
            <div className="flex min-h-[320px] items-end p-6 font-serif text-3xl">
              The frame shows up after a payment the chosen agent allows.
            </div>
          )}
        </div>

        <ol className="space-y-2">
          {steps.map((step, index) => (
            <li
              key={`${step.text}-${index}`}
              className={`rounded-2xl border px-4 py-3 text-sm ${
                step.tone === "stop"
                  ? "border-[#ffb4a8]/40 text-[#ffb4a8]"
                  : step.tone === "ok"
                    ? "border-[#b7e0c2]/40 text-[#d7ffe4]"
                    : "border-white/10 text-[#d9d0c3]"
              }`}
            >
              {step.text}{" "}
              {step.href ? (
                <a className="underline" href={step.href} target="_blank" rel="noreferrer">
                  explorer
                </a>
              ) : null}
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
