// Payment gateway for reservation deposits. Only the TEST (mock) gateway exists:
// it never moves real money (§10.2). A real gateway plugs in here — e.g. a
// "zibal" entry wrapping zibalRequest/zibalStartUrl (start) and zibalVerify
// (verify) from src/lib/zibal.ts, or "daya" with dayaCreate/dayaVerify from
// src/lib/daya.ts — using payment.token as the orderId and the callbackPath
// "/reserve/callback?token=…".

import { randomInt } from "crypto";
import type { ReservationPayment } from "@prisma/client";

export const GATEWAY_NOT_CONFIGURED = "درگاه پرداخت پیکربندی نشده است";

export interface GatewayVerifyResult {
  paid: boolean;
  amount?: number;          // Toman, when the bank reports it
  refId?: string;
  cardMask?: string;
  error?: string;
  transportError?: boolean; // bank unreachable → leave the payment pending
}

export interface ReservationGateway {
  name: "mock";
  start(p: {
    paymentToken: string;
    amount: number;
    description: string;
    callbackPath: string;
  }): Promise<{ redirectUrl: string } | { error: string }>;
  verify(payment: ReservationPayment): Promise<GatewayVerifyResult>;
}

// The mock is usable outside production, or in production only when explicitly allowed.
export function mockGatewayAllowed(): boolean {
  return process.env.NODE_ENV !== "production" || process.env.ALLOW_MOCK_GATEWAY === "1";
}

const mockGateway: ReservationGateway = {
  name: "mock",
  async start(p) {
    return { redirectUrl: "/pay/mock/" + encodeURIComponent(p.paymentToken) };
  },
  async verify(payment) {
    if (payment.gatewayState !== "paid") {
      return {
        paid: false,
        error: payment.gatewayState === "canceled" ? "پرداخت توسط شما لغو شد" : "پرداخت ناموفق بود",
      };
    }
    return {
      paid: true,
      amount: payment.amount,
      refId: String(randomInt(1_000_000_000, 10_000_000_000)),
      cardMask: "6037-99**-****-1234",
    };
  },
};

// `provider` = settings.reservationPaymentProvider (new payments) or payment.provider (verify).
export function getReservationGateway(provider: string): ReservationGateway | { error: string } {
  if (provider === "mock" && mockGatewayAllowed()) return mockGateway;
  return { error: GATEWAY_NOT_CONFIGURED };
}
