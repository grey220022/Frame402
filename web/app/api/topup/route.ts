import { agentById } from "@/lib/agents";
import { verifySignetMessage } from "@/lib/bip322";
import { topUpMessage } from "@/lib/capMessage";
import { PaymentError } from "@/lib/chain";
import { broadcastTopUp } from "@/lib/wallet";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Demo top-up: any Bitcoin wallet that signs (BIP-322) can claim N sats → N tokens.
 * Cap updates stay owner-only. Seed still broadcasts topUp on-chain.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    agentId?: unknown;
    sats?: unknown;
    address?: unknown;
    signature?: unknown;
    issuedAt?: unknown;
  } | null;

  const agentId = typeof body?.agentId === "number" ? body.agentId : Number(body?.agentId);
  const sats = typeof body?.sats === "number" ? body.sats : Number(body?.sats);
  const address = typeof body?.address === "string" ? body.address.trim() : "";
  const signature = typeof body?.signature === "string" ? body.signature : "";
  const issuedAt = typeof body?.issuedAt === "string" ? body.issuedAt : "";

  if (!Number.isInteger(agentId) || !agentById(agentId)) {
    return Response.json({ error: "BadRequest", message: "Unknown agent." }, { status: 400 });
  }
  if (!Number.isInteger(sats) || sats <= 0) {
    return Response.json({ error: "BadRequest", message: "Top-up must be a positive whole number of sats." }, { status: 400 });
  }
  if (!address || !signature || !issuedAt) {
    return Response.json({ error: "BadRequest", message: "Connect and sign with a Bitcoin wallet first." }, { status: 400 });
  }
  if (!/^tb1[a-z0-9]+$/i.test(address)) {
    return Response.json({ error: "BadRequest", message: "Expected a Signet Bitcoin address (tb1…)." }, { status: 400 });
  }

  const signedAt = Date.parse(issuedAt);
  if (!Number.isFinite(signedAt) || Math.abs(Date.now() - signedAt) > 5 * 60_000) {
    return Response.json({ error: "Expired", message: "The wallet signature is too old. Sign again." }, { status: 400 });
  }

  const message = topUpMessage(agentId, sats, issuedAt);
  const ok = verifySignetMessage(address, message, signature);
  if (!ok) {
    return Response.json({ error: "Forbidden", message: "BIP-322 signature did not verify for that address." }, { status: 403 });
  }

  try {
    const sent = await broadcastTopUp(agentId, sats);
    return Response.json({
      ok: true,
      agentId,
      sats,
      tokens: sats,
      fundedBy: address,
      txHash: sent.txHash,
      explorer: `https://signet.tachibtcscan.com/tx/${sent.txHash}`,
    });
  } catch (error) {
    if (error instanceof PaymentError) {
      return Response.json({ error: "PaymentError", message: error.message }, { status: error.status });
    }
    throw error;
  }
}
