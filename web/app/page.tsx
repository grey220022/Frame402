"use client";

import { useEffect, useState } from "react";
import { CONTRACT_ADDRESS, MAX_PER_BUY_TOKENS } from "@/lib/policy";
import type { Modality } from "@/lib/market";

type QuoteRow = { id: string; name: string; model: string; modality: Modality; priceTokens: number };

type PaymentRequired = {
  capTokens: number;
  considered: QuoteRow[];
  accepts: Array<{
    listingId: string;
    provider: string;
    model: string;
    modality: Modality;
    maxAmountRequired: string;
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
  phase: "broadcast" | "confirmed";
  priceTokens?: number;
};

const emptySteps: Step[] = [];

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
  const [prompt, setPrompt] = useState("A red paper boat crossing a night market, rain on the lanterns");
  const [listings, setListings] = useState<QuoteRow[]>([]);
  const [steps, setSteps] = useState<Step[]>(emptySteps);
  const [media, setMedia] = useState<Media | null>(null);
  const [frame, setFrame] = useState(0);
  const [busy, setBusy] = useState(false);
  const [settlement, setSettlement] = useState<Settlement | null>(null);
  const [capNote, setCapNote] = useState("Only the contract owner can change this.");

  useEffect(() => {
    void fetch("/api/marketplace")
      .then((response) => response.json())
      .then((body: { listings: QuoteRow[] }) => {
        setListings(body.listings);
      });
  }, []);

  useEffect(() => {
    if (!media || media.modality !== "video" || media.frames.length < 2) return;
    const timer = window.setInterval(() => {
      setFrame((current) => (current + 1) % media.frames.length);
    }, media.durationMs);
    return () => window.clearInterval(timer);
  }, [media]);

  async function run(listingId?: string) {
    setBusy(true);
    setMedia(null);
    setFrame(0);
    const next: Step[] = [
      {
        tone: "info",
        text: listingId
          ? "Asking for that listing, not the cheapest one."
          : `Comparing ${modality === "image" ? "text-to-image" : "text-to-video"} quotes.`,
      },
    ];
    setSteps(next);

    const payload = JSON.stringify({ prompt, modality, listingId });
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
        text: `Cheapest is ${cheapest.name} at ${cheapest.priceTokens.toLocaleString()} tokens. Selected ${offer.provider} at ${price.toLocaleString()} tokens.`,
      },
      { tone: "info", text: "402 Payment Required. Broadcasting buy() on Tachi signet." },
    ]);

    const payResponse = await fetch("/api/pay", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ listingId: offer.listingId }),
    });
    const payBody = (await payResponse.json()) as { txHash?: string; message?: string; error?: string; explorer?: string };
    if (!payResponse.ok || !payBody.txHash) {
      setSteps((current) => [
        ...current,
        { tone: "stop", text: payBody.message ?? payBody.error ?? "The wallet did not broadcast buy()." },
      ]);
      setBusy(false);
      return;
    }

    const explorer = payBody.explorer ?? `https://signet.tachibtcscan.com/tx/${payBody.txHash}`;
    setSettlement({ txHash: payBody.txHash, explorer, phase: "broadcast" });

    setSteps((current) => [
      ...current,
      {
        tone: "info",
        text: `Broadcast ${payBody.txHash}. The provider is reading that transaction from the chain.`,
        href: payBody.explorer,
      },
    ]);

    const paid = await fetch("/api/generate", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-payment": encodeTx(payBody.txHash),
      },
      body: payload,
    });
    const result = (await paid.json()) as {
      error?: string;
      message?: string;
      media?: Media;
      provider?: string;
      priceTokens?: number;
      explorer?: string;
      txHash?: string;
    };

    if (paid.status === 403 || result.error === "OverCap") {
      setSteps((current) => [
        ...current,
        {
          tone: "stop",
          text: result.message ?? `Rejected. ${price.toLocaleString()} tokens is over the ${MAX_PER_BUY_TOKENS.toLocaleString()} token cap.`,
        },
      ]);
      setBusy(false);
      return;
    }

    if (!paid.ok || !result.media) {
      setSteps((current) => [...current, { tone: "stop", text: result.message ?? result.error ?? "Payment failed." }]);
      setBusy(false);
      return;
    }

    setMedia(result.media);
    setFrame(0);
    setSettlement({
      txHash: result.txHash ?? payBody.txHash,
      explorer: result.explorer ?? explorer,
      phase: "confirmed",
      priceTokens: result.priceTokens,
    });
    setSteps((current) => [
      ...current,
      {
        tone: "ok",
        text: `Receipt confirmed. buy() settled ${result.priceTokens?.toLocaleString()} tokens in ${result.txHash}.`,
        href: result.explorer,
      },
    ]);
    setBusy(false);
  }

  async function tryRaiseCap() {
    const response = await fetch("/api/cap", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ capTokens: 100_000 }),
    });
    const body = (await response.json()) as { message?: string; error?: string };
    setCapNote(body.message ?? body.error ?? `HTTP ${response.status}`);
  }

  const visible = listings.filter((listing) => listing.modality === modality).sort((a, b) => a.priceTokens - b.priceTokens);
  const premium = visible.find((listing) => listing.priceTokens > MAX_PER_BUY_TOKENS);

  return (
    <main className="mx-auto grid max-w-6xl gap-8 px-5 py-10 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:px-8">
      <section>
        <p className="font-mono text-xs tracking-[0.22em] text-[#e8a84a]">FRAME402 · TACHI SIGNET</p>
        <h1 className="mt-3 font-serif text-5xl leading-none">Buy a frame. Keep the cap.</h1>
        <p className="mt-4 max-w-xl text-[#d9d0c3]">
          Pick text to image or text to video. The wallet broadcasts buy() on Tachi signet, and the server returns a frame
          only after that transaction's receipt succeeds. Seedance 2.5 is mocked.
        </p>

        <div className="mt-8 flex gap-2" role="tablist" aria-label="Generation type">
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
          {premium ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(premium.id)}
              className="rounded-full border border-white/20 px-5 py-2 text-sm"
            >
              Try {premium.name} ({premium.priceTokens.toLocaleString()} tokens)
            </button>
          ) : null}
        </div>

        <ul className="mt-8 space-y-2">
          {visible.map((listing) => {
            const over = listing.priceTokens > MAX_PER_BUY_TOKENS;
            const cheapest = visible[0]?.id === listing.id;
            return (
              <li key={listing.id} className="flex items-center justify-between rounded-2xl border border-white/10 px-4 py-3">
                <div>
                  <div className="text-sm">
                    {listing.name}
                    {cheapest ? <span className="ml-2 text-[#e8a84a]">cheapest</span> : null}
                  </div>
                  <div className="font-mono text-xs text-[#b7aa9a]">{listing.model}</div>
                </div>
                <div className={over ? "text-[#ffb4a8]" : "text-[#f4efe6]"}>
                  {listing.priceTokens.toLocaleString()} tokens
                  {over ? " · over cap" : ""}
                </div>
              </li>
            );
          })}
        </ul>

        <div className="mt-6 rounded-2xl border border-white/10 px-4 py-3 text-sm">
          <div className="flex items-center justify-between gap-4">
            <span>Spending cap</span>
            <span className="font-mono">{MAX_PER_BUY_TOKENS.toLocaleString()} tokens / buy</span>
          </div>
          <p className="mt-2 text-[#b7aa9a]">{capNote}</p>
          <button type="button" onClick={() => void tryRaiseCap()} className="mt-3 text-sm underline">
            Ask the agent to raise the cap
          </button>
          <p className="mt-3 font-mono text-[11px] text-[#8d8274]">
            {CONTRACT_ADDRESS}
          </p>
        </div>
      </section>

      <section className="flex flex-col gap-4">
        {settlement ? (
          <div className="rounded-[28px] border border-[#e8a84a]/70 bg-[#e8a84a]/10 p-5">
            <p className="font-mono text-xs tracking-[0.18em] text-[#e8a84a]">
              {settlement.phase === "confirmed" ? "RECEIPT CONFIRMED" : "JUST BROADCAST"}
            </p>
            <p className="mt-3 break-all font-mono text-sm leading-6">{settlement.txHash}</p>
            <a
              href={settlement.explorer}
              target="_blank"
              rel="noreferrer"
              className="mt-4 inline-flex rounded-full bg-[#e8a84a] px-4 py-2 text-sm font-medium text-[#14120e]"
            >
              Open this transaction
            </a>
            <p className="mt-3 text-sm text-[#d9d0c3]">
              {settlement.phase === "confirmed"
                ? `This receipt paid ${settlement.priceTokens?.toLocaleString()} tokens. A second generate with the same transaction is rejected.`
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
                <span className="font-mono text-xs">{media.modality === "video" ? "Seedance 2.5 mock" : "still"}</span>
              </div>
            </div>
          ) : (
            <div className="flex min-h-[320px] items-end p-6 font-serif text-3xl">The frame shows up after a payment the cap allows.</div>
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
