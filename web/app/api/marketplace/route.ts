import { readCaps } from "@/lib/chain";
import { LISTINGS } from "@/lib/market";
import { CONTRACT_ADDRESS, VAULT_ADDRESS } from "@/lib/policy";

export const dynamic = "force-dynamic";

export async function GET() {
  const caps = await readCaps();
  return Response.json({
    capTokens: caps.capTokens,
    dailyCapTokens: caps.dailyCapTokens,
    contract: CONTRACT_ADDRESS,
    vault: VAULT_ADDRESS,
    listings: LISTINGS,
  });
}
