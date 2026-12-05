import { PaymentError } from "@/lib/chain";
import { agentById } from "@/lib/agents";
import { LISTINGS } from "@/lib/market";
import { broadcastBuy } from "@/lib/wallet";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { listingId?: unknown; agentId?: unknown } | null;
  const listingId = typeof body?.listingId === "string" ? body.listingId : "";
  const agentId = typeof body?.agentId === "number" ? body.agentId : Number(body?.agentId);
  const listing = LISTINGS.find((item) => item.id === listingId);
  if (!listing) return Response.json({ error: "Unknown listing." }, { status: 404 });
  if (!Number.isInteger(agentId) || !agentById(agentId)) {
    return Response.json({ error: "Unknown agent." }, { status: 404 });
  }

  try {
    const sent = await broadcastBuy(agentId, listing.productId);
    return Response.json({
      txHash: sent.txHash,
      agentId,
      productId: listing.productId,
      priceTokens: listing.priceTokens,
      explorer: `https://signet.tachibtcscan.com/tx/${sent.txHash}`,
    });
  } catch (error) {
    if (error instanceof PaymentError) {
      return Response.json(
        {
          error:
            error.message.includes("OverCap") || error.message.includes("OverDailyCap") || error.message.includes("Poor")
              ? error.message.includes("Poor")
                ? "Poor"
                : "OverCap"
              : "PaymentError",
          message: error.message,
        },
        { status: error.status },
      );
    }
    throw error;
  }
}
