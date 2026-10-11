import { settlePaymentCallback } from "@/lib/reservations";

export const dynamic = "force-dynamic";

// Deposit gateway callback (GET ?token=). Does not depend on the customer
// cookie. Relative Location: behind the proxy req.url is the internal origin.
export async function GET(req: Request) {
  const token = (new URL(req.url).searchParams.get("token") ?? "").slice(0, 100);
  const location = await settlePaymentCallback(token);
  return new Response(null, { status: 303, headers: { Location: location } });
}
