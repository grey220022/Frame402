import { MAX_PER_BUY_SATS } from "@/lib/policy";

export const dynamic = "force-dynamic";

/**
 * Mirrors ProductVault.setMaxPerBuy. The agent and the browser never have the
 * owner key, so this always refuses in the demo.
 */
export async function POST(request: Request) {
  const presented = request.headers.get("x-owner-key");
  const ownerKey = process.env.OWNER_KEY;
  if (!ownerKey || presented !== ownerKey) {
    return Response.json(
      {
        error: "Forbidden",
        capSats: MAX_PER_BUY_SATS,
        message: "Only the owner can change the spending cap.",
      },
      { status: 403 },
    );
  }

  const body = (await request.json().catch(() => null)) as { capSats?: unknown } | null;
  return Response.json({
    ok: true,
    capSats: typeof body?.capSats === "number" ? body.capSats : MAX_PER_BUY_SATS,
  });
}
