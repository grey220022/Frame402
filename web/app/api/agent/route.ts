import { agentById } from "@/lib/agents";
import { PaymentError, readAgent } from "@/lib/chain";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const id = Number(new URL(request.url).searchParams.get("id"));
  if (!Number.isInteger(id) || !agentById(id)) {
    return Response.json({ error: "Unknown agent." }, { status: 404 });
  }
  try {
    const snapshot = await readAgent(id);
    const profile = agentById(id)!;
    return Response.json({ ...profile, ...snapshot });
  } catch (error) {
    if (error instanceof PaymentError) {
      return Response.json({ error: "PaymentError", message: error.message }, { status: error.status });
    }
    throw error;
  }
}
