import { AGENTS } from "@/lib/agents";
import { LISTINGS } from "@/lib/market";
import { CONTRACT_ADDRESS, VAULT_ADDRESS } from "@/lib/policy";

export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({
    contract: CONTRACT_ADDRESS,
    vault: VAULT_ADDRESS,
    agents: AGENTS,
    listings: LISTINGS,
  });
}
