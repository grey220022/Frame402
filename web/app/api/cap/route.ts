import { recoverMessageAddress } from "viem";
import { agentById } from "@/lib/agents";
import { capUpdateMessage } from "@/lib/capMessage";
import { PaymentError, readAgent } from "@/lib/chain";
import { ACCOUNT_ADDRESS } from "@/lib/policy";
import { broadcastCapUpdate } from "@/lib/wallet";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Owner-only agent cap change. Browser wallet proves identity; seed broadcasts setAgentCaps.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    agentId?: unknown;
    capTokens?: unknown;
    dailyCapTokens?: unknown;
    address?: unknown;
    signature?: unknown;
    issuedAt?: unknown;
  } | null;

  const agentId = typeof body?.agentId === "number" ? body.agentId : Number(body?.agentId);
  const capTokens = typeof body?.capTokens === "number" ? body.capTokens : NaN;
  const dailyCapTokens = typeof body?.dailyCapTokens === "number" ? body.dailyCapTokens : NaN;
  const address = typeof body?.address === "string" ? body.address : "";
  const signature = typeof body?.signature === "string" ? body.signature : "";
  const issuedAt = typeof body?.issuedAt === "string" ? body.issuedAt : "";

  if (!Number.isInteger(agentId) || !agentById(agentId)) {
    return Response.json({ error: "BadRequest", message: "Unknown agent." }, { status: 400 });
  }
  if (!Number.isFinite(capTokens) || capTokens <= 0 || !Number.isInteger(capTokens)) {
    return Response.json({ error: "BadRequest", message: "Per-buy cap must be a positive integer." }, { status: 400 });
  }
  if (!Number.isFinite(dailyCapTokens) || dailyCapTokens <= 0 || !Number.isInteger(dailyCapTokens)) {
    return Response.json({ error: "BadRequest", message: "Daily cap must be a positive integer." }, { status: 400 });
  }
  if (dailyCapTokens < capTokens) {
    return Response.json(
      { error: "BadRequest", message: "Daily cap must be greater than or equal to the per-buy cap." },
      { status: 400 },
    );
  }
  if (!address || !signature || !issuedAt) {
    return Response.json({ error: "BadRequest", message: "Connect and sign with a wallet first." }, { status: 400 });
  }

  const signedAt = Date.parse(issuedAt);
  if (!Number.isFinite(signedAt) || Math.abs(Date.now() - signedAt) > 5 * 60_000) {
    return Response.json({ error: "Expired", message: "The wallet signature is too old. Sign again." }, { status: 400 });
  }

  const message = capUpdateMessage(agentId, capTokens, dailyCapTokens, issuedAt);
  const recovered = await recoverMessageAddress({ message, signature: signature as `0x${string}` }).catch(() => null);
  if (!recovered || recovered.toLowerCase() !== address.toLowerCase()) {
    return Response.json({ error: "Forbidden", message: "Wallet signature does not match the connected address." }, { status: 403 });
  }
  if (address.toLowerCase() !== ACCOUNT_ADDRESS.toLowerCase()) {
    const caps = await readAgent(agentId).catch(() => null);
    return Response.json(
      {
        error: "Forbidden",
        agentId,
        capTokens: caps?.capTokens,
        dailyCapTokens: caps?.dailyCapTokens,
        message: "Only the contract owner can change these caps.",
      },
      { status: 403 },
    );
  }

  try {
    const sent = await broadcastCapUpdate(agentId, capTokens, dailyCapTokens);
    return Response.json({
      ok: true,
      agentId,
      capTokens,
      dailyCapTokens,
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
