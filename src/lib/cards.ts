// Bank-card helpers (کارت‌به‌کارت).

// Keep only digits (also converts Persian/Arabic digits to Latin).
export function normalizeCardNumber(raw: string): string {
  return (raw || "")
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/\D/g, "");
}

// Group into 4-4-4-4 for display.
export function formatCardNumber(raw: string): string {
  const d = normalizeCardNumber(raw);
  return d.replace(/(.{4})/g, "$1 ").trim();
}

export function isValidCardNumber(raw: string): boolean {
  return normalizeCardNumber(raw).length === 16;
}
