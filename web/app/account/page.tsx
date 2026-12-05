import Link from "next/link";
import { AGENTS } from "@/lib/agents";
import { readAgent } from "@/lib/chain";
import { AccountClient } from "./account-client";

export const dynamic = "force-dynamic";

type PageProps = {
  searchParams?: Promise<{ agent?: string }>;
};

export default async function AccountPage({ searchParams }: PageProps) {
  const params = (await searchParams) ?? {};
  const requested = Number(params.agent ?? AGENTS[1]?.id ?? 1);
  const agentId = AGENTS.some((agent) => agent.id === requested) ? requested : (AGENTS[0]?.id ?? 1);
  const profile = AGENTS.find((agent) => agent.id === agentId)!;

  let snapshot: Awaited<ReturnType<typeof readAgent>> | null = null;
  let problem: string | null = null;
  try {
    snapshot = await readAgent(agentId);
  } catch (error) {
    problem = error instanceof Error ? error.message : "Could not read the agent.";
  }

  return (
    <main className="mx-auto max-w-xl px-5 py-10">
      <div className="flex items-center justify-between gap-4">
        <p className="font-mono text-xs tracking-[0.22em] text-[#e8a84a]">FRAME402 · TACHI SIGNET</p>
        <Link href="/" className="text-sm underline">
          Studio
        </Link>
      </div>
      <h1 className="mt-3 font-serif text-5xl leading-none">Each agent keeps its own purse.</h1>
      <p className="mt-4 text-[#d9d0c3]">
        Pick which agent you are looking at. Balance, per-buy cap, and daily cap all live on the Tachi contract. Top up
        claims sats and mints the same number of tokens onto that agent.
      </p>

      <div className="mt-8 flex flex-wrap gap-2">
        {AGENTS.map((agent) => (
          <Link
            key={agent.id}
            href={`/account?agent=${agent.id}`}
            className={`rounded-full px-4 py-2 text-sm ${
              agent.id === agentId ? "bg-[#f4efe6] text-[#14120e]" : "border border-white/20 text-[#f4efe6]"
            }`}
          >
            {agent.name}
          </Link>
        ))}
      </div>
      <p className="mt-3 text-sm text-[#d9d0c3]">{profile.blurb}</p>

      {problem || !snapshot ? (
        <p className="mt-8 rounded-2xl border border-[#ffb4a8]/40 px-4 py-3 text-sm text-[#ffb4a8]">{problem}</p>
      ) : (
        <div className="mt-8 space-y-3">
          <section className="rounded-[28px] border border-white/10 px-5 py-5">
            <p className="text-sm text-[#b7aa9a]">Budget left</p>
            <p className="mt-2 font-serif text-5xl">{snapshot.balanceTokens.toLocaleString()}</p>
            <p className="mt-1 text-sm text-[#d9d0c3]">tokens {profile.name} can still spend</p>
          </section>
          <section className="rounded-[28px] border border-white/10 px-5 py-5">
            <p className="text-sm text-[#b7aa9a]">Per-buy ceiling</p>
            <p className="mt-2 font-serif text-5xl">{snapshot.capTokens.toLocaleString()}</p>
            <p className="mt-1 text-sm text-[#d9d0c3]">tokens allowed in one purchase</p>
          </section>
          <section className="rounded-[28px] border border-white/10 px-5 py-5">
            <p className="text-sm text-[#b7aa9a]">Daily ceiling</p>
            <p className="mt-2 font-serif text-5xl">{snapshot.dailyCapTokens.toLocaleString()}</p>
            <p className="mt-1 text-sm text-[#d9d0c3]">tokens allowed across today</p>
          </section>
          <section className="rounded-[28px] border border-white/10 px-5 py-5">
            <p className="text-sm text-[#b7aa9a]">Spent today</p>
            <p className="mt-2 font-serif text-5xl">{snapshot.spentTodayTokens.toLocaleString()}</p>
            <p className="mt-1 text-sm text-[#d9d0c3]">tokens already settled today</p>
          </section>
          <section className="rounded-[28px] border border-white/10 px-5 py-5">
            <p className="text-sm text-[#b7aa9a]">Room left today</p>
            <p className="mt-2 font-serif text-5xl">{snapshot.remainingTodayTokens.toLocaleString()}</p>
            <p className="mt-1 text-sm text-[#d9d0c3]">tokens still allowed before midnight</p>
          </section>
          <AccountClient
            agentId={agentId}
            agentName={profile.name}
            capTokens={snapshot.capTokens}
            dailyCapTokens={snapshot.dailyCapTokens}
          />
        </div>
      )}
    </main>
  );
}
