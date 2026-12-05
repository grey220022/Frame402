import Link from "next/link";
import { readAccount } from "@/lib/chain";
import { AccountClient } from "./account-client";

export const dynamic = "force-dynamic";

export default async function AccountPage() {
  let account: Awaited<ReturnType<typeof readAccount>> | null = null;
  let problem: string | null = null;
  try {
    account = await readAccount();
  } catch (error) {
    problem = error instanceof Error ? error.message : "Could not read the account.";
  }

  return (
    <main className="mx-auto max-w-xl px-5 py-10">
      <div className="flex items-center justify-between gap-4">
        <p className="font-mono text-xs tracking-[0.22em] text-[#e8a84a]">FRAME402 · TACHI SIGNET</p>
        <Link href="/" className="text-sm underline">
          Studio
        </Link>
      </div>
      <h1 className="mt-3 font-serif text-5xl leading-none">The agent can spend. It cannot raise the roof.</h1>
      <p className="mt-4 text-[#d9d0c3]">
        Live budget and caps from the Tachi contract. An agent can buy a frame under these limits. Only the owner can
        rewrite them.
      </p>

      {problem || !account ? (
        <p className="mt-8 rounded-2xl border border-[#ffb4a8]/40 px-4 py-3 text-sm text-[#ffb4a8]">{problem}</p>
      ) : (
        <div className="mt-8 space-y-3">
          <section className="rounded-[28px] border border-white/10 px-5 py-5">
            <p className="text-sm text-[#b7aa9a]">Budget left</p>
            <p className="mt-2 font-serif text-5xl">{account.balanceTokens.toLocaleString()}</p>
            <p className="mt-1 text-sm text-[#d9d0c3]">tokens the agent can still spend</p>
          </section>
          <section className="rounded-[28px] border border-white/10 px-5 py-5">
            <p className="text-sm text-[#b7aa9a]">Per-buy ceiling</p>
            <p className="mt-2 font-serif text-5xl">{account.capTokens.toLocaleString()}</p>
            <p className="mt-1 text-sm text-[#d9d0c3]">tokens allowed in one purchase</p>
          </section>
          <section className="rounded-[28px] border border-white/10 px-5 py-5">
            <p className="text-sm text-[#b7aa9a]">Daily ceiling</p>
            <p className="mt-2 font-serif text-5xl">{account.dailyCapTokens.toLocaleString()}</p>
            <p className="mt-1 text-sm text-[#d9d0c3]">tokens allowed across today</p>
          </section>
          <section className="rounded-[28px] border border-white/10 px-5 py-5">
            <p className="text-sm text-[#b7aa9a]">Spent today</p>
            <p className="mt-2 font-serif text-5xl">{account.spentTodayTokens.toLocaleString()}</p>
            <p className="mt-1 text-sm text-[#d9d0c3]">tokens already settled today</p>
          </section>
          <section className="rounded-[28px] border border-white/10 px-5 py-5">
            <p className="text-sm text-[#b7aa9a]">Room left today</p>
            <p className="mt-2 font-serif text-5xl">{account.remainingTodayTokens.toLocaleString()}</p>
            <p className="mt-1 text-sm text-[#d9d0c3]">tokens still allowed before midnight</p>
          </section>
          <p className="break-all px-1 font-mono text-[11px] text-[#8d8274]">{account.address}</p>
          <AccountClient account={account} />
        </div>
      )}
    </main>
  );
}
