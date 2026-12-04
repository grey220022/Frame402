import { LISTINGS } from "@/lib/market";
import { CONTRACT_ADDRESS, MAX_PER_BUY_TOKENS, VAULT_ADDRESS } from "@/lib/policy";

export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({
    capTokens: MAX_PER_BUY_TOKENS,
    contract: CONTRACT_ADDRESS,
    vault: VAULT_ADDRESS,
    listings: LISTINGS,
  });
}
