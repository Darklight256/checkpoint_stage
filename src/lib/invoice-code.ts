import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";

// Runs an end-of-session transaction that allocates an invoice code, retrying
// the whole transaction if a concurrent end grabbed the same code (P2002 on
// Invoice.code). nextInvoiceCode is recomputed on each attempt.
export async function withInvoiceCodeRetry<T>(fn: () => Promise<T>, attempts = 6): Promise<T> {
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      const collision =
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === "P2002" &&
        // only retry on the invoice code unique constraint, not e.g. clientRef
        String((e.meta as { target?: unknown } | undefined)?.target ?? "").includes("code");
      if (collision && i < attempts - 1) continue;
      throw e;
    }
  }
  throw new Error("INVOICE_CODE_RETRY_EXHAUSTED");
}

// Short, numeric, easy-to-type order code (e.g. "1042").
// Sequential from 1001 so it stays 4 digits with no leading zeros; collisions
// (concurrent ends) are skipped by probing the next free number.
export async function nextInvoiceCode(): Promise<string> {
  const base = await prisma.invoice.count();
  for (let i = 0; i < 50; i++) {
    const candidate = String(1001 + base + i);
    const exists = await prisma.invoice.findUnique({ where: { code: candidate } });
    if (!exists) return candidate;
  }
  // Fallback: a free 5-digit number.
  for (let i = 0; i < 12; i++) {
    const candidate = String(Math.floor(10000 + Math.random() * 90000));
    const exists = await prisma.invoice.findUnique({ where: { code: candidate } });
    if (!exists) return candidate;
  }
  return String(Date.now()).slice(-6);
}
