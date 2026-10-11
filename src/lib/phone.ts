// Iranian mobile numbers — normalization and lookup across the legacy formats
// staff may have typed into Customer.phone.

import { prisma } from "./prisma";
import { toLatinDigits, toPersianDigits } from "./format";

// Accepts Persian/Arabic digits, spaces, dashes, +98 / 0098 / 98 / 9… / 09…
// and returns the canonical "09XXXXXXXXX", or null when it isn't a mobile.
export function normalizeIranMobile(input: string): string | null {
  let s = toLatinDigits(String(input ?? "")).replace(/[\s\-()]/g, "");
  if (s.startsWith("+98")) s = s.slice(3);
  else if (s.startsWith("0098")) s = s.slice(4);
  else if (s.startsWith("98") && s.length === 12) s = s.slice(2);
  if (/^9\d{9}$/.test(s)) s = "0" + s;
  return /^09\d{9}$/.test(s) ? s : null;
}

// Finds the customer owning a normalized phone, whatever format it was stored in.
export async function findCustomerByPhone(normalized: string) {
  const ten = normalized.slice(1); // 9XXXXXXXXX
  const variants = [normalized, `+98${ten}`, `98${ten}`, ten, `0098${ten}`, toPersianDigits(normalized)];
  const exact = await prisma.customer.findFirst({ where: { phone: { in: variants } } });
  if (exact) return exact;

  // Fallback for oddly formatted rows ("0912 123 4567", mixed digits…):
  // narrow by the last 4 digits, then confirm by normalizing in JS.
  const tail = ten.slice(-4);
  const candidates = await prisma.customer.findMany({
    where: { OR: [{ phone: { contains: tail } }, { phone: { contains: toPersianDigits(tail) } }] },
    take: 500,
  });
  return candidates.find((c) => c.phone && normalizeIranMobile(c.phone) === normalized) ?? null;
}
