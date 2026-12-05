import { recoverMessageAddress } from "viem";
import { agentById } from "@/lib/agents";
import { topUpMessage } from "@/lib/capMessage";
import { PaymentError } from "@/lib/chain";
import { ACCOUNT_ADDRESS } from "@/lib/policy";
import { broadcastTopUp } from "@/lib/wallet";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Demo top-up: claim N sats and mint N tokens onto an agent.
 * Browser wallet proves identity; seed broadcasts topUp.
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
  const address = typeof body?.address === "string" ? body.address : "";
  const signature = typeof body?.signature === "string" ? body.signature : "";
  const issuedAt = typeof body?.issuedAt === "string" ? body.issuedAt : "";

  if (!Number.isInteger(agentId) || !agentById(agentId)) {
    return Response.json({ error: "BadRequest", message: "Unknown agent." }, { status: 400 });
  }
  if (!Number.isInteger(sats) || sats <= 0) {
    return Response.json({ error: "BadRequest", message: "Top-up must be a positive whole number of sats." }, { status: 400 });
  }
  if (!address || !signature || !issuedAt) {
    return Response.json({ error: "BadRequest", message: "Connect and sign with a wallet first." }, { status: 400 });
  }

  const signedAt = Date.parse(issuedAt);
  if (!Number.isFinite(signedAt) || Math.abs(Date.now() - signedAt) > 5 * 60_000) {
    return Response.json({ error: "Expired", message: "The wallet signature is too old. Sign again." }, { status: 400 });
  }

  const message = topUpMessage(agentId, sats, issuedAt);
  const recovered = await recoverMessageAddress({ message, signature: signature as `0x${string}` }).catch(() => null);
  if (!recovered || recovered.toLowerCase() !== address.toLowerCase()) {
    return Response.json({ error: "Forbidden", message: "Wallet signature does not match the connected address." }, { status: 403 });
  }
  if (address.toLowerCase() !== ACCOUNT_ADDRESS.toLowerCase()) {
    return Response.json(
      {
        error: "Forbidden",
        message: "Only the contract owner can top up an agent in this demo.",
      },
      { status: 403 },
    );
  }

  try {
    const sent = await broadcastTopUp(agentId, sats);
    return Response.json({
      ok: true,
      agentId,
      sats,
      tokens: sats,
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
