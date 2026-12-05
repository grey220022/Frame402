import { PaymentError, readAgent, verifyBuy } from "@/lib/chain";
import { agentById } from "@/lib/agents";
import { chooseListing, listingsFor, type Modality } from "@/lib/market";
import { renderListing } from "@/lib/generate";
import { CONTRACT_ADDRESS } from "@/lib/policy";

export const dynamic = "force-dynamic";
/** Wait for Taurus-broadcast buy() receipts on signet. */
export const maxDuration = 60;

type Body = {
  prompt?: unknown;
  modality?: unknown;
  listingId?: unknown;
  agentId?: unknown;
};

function parseAgentId(value: unknown): number | null {
  const id = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isInteger(id) || !agentById(id)) return null;
  return id;
}

async function paymentRequired(modality: Modality, agentId: number, listingId?: string) {
  const considered = listingsFor(modality);
  const chosen = chooseListing(modality, listingId);
  const agent = await readAgent(agentId);
  return Response.json(
    {
      x402Version: 1,
      error: "Payment Required",
      agentId,
      capTokens: agent.capTokens,
      dailyCapTokens: agent.dailyCapTokens,
      balanceTokens: agent.balanceTokens,
      considered: considered.map((listing) => ({
        id: listing.id,
        name: listing.name,
        model: listing.model,
        priceTokens: listing.priceTokens,
      })),
      accepts: [
        {
          scheme: "exact",
          network: "tachi-signet",
          asset: "tokens",
          maxAmountRequired: String(chosen.priceTokens),
          payTo: CONTRACT_ADDRESS,
          listingId: chosen.id,
          productId: chosen.productId,
          agentId,
          provider: chosen.name,
          model: chosen.model,
          modality,
          resource: "/api/generate",
          description: `${chosen.name} ${modality} generation`,
        },
      ],
    },
    { status: 402 },
  );
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Body | null;
  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  const modality = body?.modality;
  const listingId = typeof body?.listingId === "string" ? body.listingId : undefined;
  const agentId = parseAgentId(body?.agentId);

  if (!prompt) {
    return Response.json({ error: "Enter a prompt." }, { status: 400 });
  }
  if (modality !== "image" && modality !== "video") {
    return Response.json({ error: "Choose text to image or text to video." }, { status: 400 });
  }
  if (!agentId) {
    return Response.json({ error: "Choose an agent." }, { status: 400 });
  }

  let chosen;
  try {
    chosen = chooseListing(modality, listingId);
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Unknown listing" }, { status: 404 });
  }

  const payment = request.headers.get("x-payment");
  if (!payment) return paymentRequired(modality, agentId, listingId);

  let txHash = "";
  try {
    const decoded = JSON.parse(Buffer.from(payment, "base64url").toString("utf8")) as { txHash?: unknown };
    txHash = typeof decoded.txHash === "string" ? decoded.txHash.toLowerCase().replace(/^0x/, "") : "";
  } catch {
    return Response.json({ error: "Unreadable X-PAYMENT header." }, { status: 400 });
  }
  if (!/^[0-9a-f]{64}$/.test(txHash)) {
    return Response.json({ error: "X-PAYMENT must carry a Tachi transaction hash." }, { status: 400 });
  }

  try {
    const settled = await verifyBuy(txHash, agentId, chosen.productId, chosen.priceTokens);
    const media = renderListing(chosen, prompt);
    return Response.json({
      paid: true,
      txHash: settled.txHash,
      explorer: settled.explorer,
      agentId: settled.agentId,
      priceTokens: settled.priceTokens,
      provider: chosen.name,
      media,
    });
  } catch (error) {
    if (error instanceof PaymentError) {
      return Response.json(
        {
          error: error.message.includes("OverCap") || error.message.includes("OverDailyCap") ? "OverCap" : "PaymentError",
          message: error.message,
          txHash,
        },
        { status: error.status },
      );
    }
    throw error;
  }
}
