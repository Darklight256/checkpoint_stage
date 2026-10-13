// The reservation deposit is already collected. Keep it separate from payments
// taken at the venue so it cannot be collected or counted twice.
export function invoiceRemaining(invoice: { totalAmount: number; depositApplied: number; paidAmount: number }): number {
  return Math.max(0, invoice.totalAmount - invoice.depositApplied - invoice.paidAmount);
}

export function reservationDepositApplied(totalAmount: number, reservation: { depositStatus: string; depositAmount: number } | null | undefined): number {
  return reservation?.depositStatus === "applied"
    ? Math.min(Math.max(0, totalAmount), Math.max(0, reservation.depositAmount))
    : 0;
}

export function invoiceStatus(invoice: { totalAmount: number; depositApplied: number }, paidAmount: number): "paid" | "partial" | "unpaid" {
  const covered = invoice.depositApplied + paidAmount;
  return covered >= invoice.totalAmount ? "paid" : covered > 0 ? "partial" : "unpaid";
}
