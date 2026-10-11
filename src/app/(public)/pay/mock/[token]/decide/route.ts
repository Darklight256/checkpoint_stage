import { prisma } from "@/lib/prisma";
import { mockGatewayAllowed } from "@/lib/reservation-gateway";

export const dynamic = "force-dynamic";

const OUTCOMES = ["paid", "failed", "canceled"];

const see = (location: string) => new Response(null, { status: 303, headers: { Location: location } });

// TEST gateway decision (plain form POST from /pay/mock/[token]). Records the
// simulated bank answer once, then hands over to the real callback flow.
export async function POST(req: Request, props: { params: Promise<{ token: string }> }) {
  const { token } = await props.params;
  const back = `/pay/mock/${encodeURIComponent(token)}`;
  let outcome = "";
  try {
    outcome = String((await req.formData()).get("outcome") ?? "");
  } catch {
    // not a form post
  }
  if (!mockGatewayAllowed() || !OUTCOMES.includes(outcome)) return see(back);

  const res = await prisma.reservationPayment.updateMany({
    where: { token, provider: "mock", status: "pending", gatewayState: null },
    data: { gatewayState: outcome },
  });
  // count 0 → already processed; the mock page shows "این تراکنش قبلاً پردازش شده است".
  return see(res.count === 1 ? `/reserve/callback?token=${encodeURIComponent(token)}` : back);
}
