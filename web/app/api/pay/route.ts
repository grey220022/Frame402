import { PaymentError } from "@/lib/chain";
import { agentById } from "@/lib/agents";
import { LISTINGS } from "@/lib/market";
import { broadcastBuy } from "@/lib/wallet";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function revertLabel(reason: string) {
  if (reason.includes("Poor")) return "Poor";
  if (reason.includes("OverCap") || reason.includes("OverDailyCap")) return "OverCap";
  return "PaymentError";
}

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
    const explorer = `https://signet.tachibtcscan.com/tx/${sent.txHash}`;
    if (!sent.ok) {
      return Response.json(
        {
          error: revertLabel(sent.reason),
          message: `Receipt status 0: the contract reverted with ${sent.reason}.`,
          txHash: sent.txHash,
          explorer,
          agentId,
          productId: listing.productId,
          priceTokens: listing.priceTokens,
        },
        { status: 403 },
      );
    }
    return Response.json({
      txHash: sent.txHash,
      agentId,
      productId: listing.productId,
      priceTokens: listing.priceTokens,
      explorer,
    });
  } catch (error) {
    if (error instanceof PaymentError) {
      return Response.json(
        {
          error: revertLabel(error.message),
          message: error.message,
        },
        { status: error.status },
      );
    }
    throw error;
  }
}
