import { PaymentError } from "@/lib/chain";
import { LISTINGS } from "@/lib/market";
import { broadcastBuy } from "@/lib/wallet";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { listingId?: unknown } | null;
  const listingId = typeof body?.listingId === "string" ? body.listingId : "";
  const listing = LISTINGS.find((item) => item.id === listingId);
  if (!listing) return Response.json({ error: "Unknown listing." }, { status: 404 });

  try {
    const sent = await broadcastBuy(listing.productId);
    return Response.json({
      txHash: sent.txHash,
      productId: listing.productId,
      priceTokens: listing.priceTokens,
      explorer: `https://signet.tachibtcscan.com/tx/${sent.txHash}`,
    });
  } catch (error) {
    if (error instanceof PaymentError) {
      return Response.json(
        {
          error: error.message.includes("OverCap") ? "OverCap" : "PaymentError",
          message: error.message,
        },
        { status: error.status },
      );
    }
    throw error;
  }
}
