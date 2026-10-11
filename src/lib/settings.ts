import { prisma } from "./prisma";

export interface ShopSettings {
  shopName: string;
  shopPhone: string;
  shopAddress: string;
  taxPercent: number;
  enableSounds: boolean;
  longSessionAlertMinutes: number;
  defaultTariffId?: string | null;
  // Kavenegar SMS gateway
  kavenegarApiKey: string;
  kavenegarSender: string;
  // Kavenegar "verify/lookup" template for customer login codes ("" → plain sendSms)
  kavenegarOtpTemplate: string;
  // Online reservation (customer panel)
  reservationEnabled: boolean;
  reservationDepositPercent: number;     // 0..100; device.depositPercent overrides
  reservationOpenTime: string;           // HH:MM
  reservationCloseTime: string;          // HH:MM; ≤ open wraps past midnight
  reservationDaysAhead: number;          // 1..30
  reservationMinLeadMinutes: number;     // a slot must start ≥ this far from now
  reservationMaxHours: number;           // per booking, 1..12
  reservationHoldMinutes: number;        // unpaid hold lifetime, 5..60
  reservationCancelDeadlineHours: number;
  reservationCancelPenaltyPercent: number;
  reservationNoShowGraceMinutes: number; // staff may mark no-show after start + this
  reservationInstructions: string;
  reservationPaymentProvider: string;    // only "mock" is implemented
  // Public landing page
  shopLat: number;
  shopLng: number;
  landingTagline: string;
  instagram: string;
  // Public site base URL (used for payment gateway callbacks)
  siteUrl: string;
  // Online payment provider: "daya" | "zibal" | "none"
  paymentProvider: string;
  // Daya gateway (diwai.ir) — API key may also come from env DAYA_PAY_KEY
  dayaPayKey: string;
  // Zibal payment gateway
  zibalEnabled: boolean;
  zibalMerchant: string;
  // Saman Kish Central PC-POS (کارتخوان) — credentials from Saman Kish
  pcposEnabled: boolean;
  pcposUsername: string;
  pcposPassword: string;
  pcposTerminalId: string;
  // Enamad trust seal
  enamadId: string;
  enamadCode: string;
}

const DEFAULTS: ShopSettings = {
  shopName: "گیم نت چک‌پوینت",
  shopPhone: "09383054391",
  shopAddress: "تهران",
  taxPercent: 0,
  enableSounds: true,
  longSessionAlertMinutes: 180,
  defaultTariffId: null,
  kavenegarApiKey: "",
  kavenegarSender: "",
  kavenegarOtpTemplate: "",
  // Off until the shop has set up its catalog (the dev seed turns it on).
  reservationEnabled: false,
  reservationDepositPercent: 30,
  reservationOpenTime: "10:00",
  reservationCloseTime: "02:00",
  reservationDaysAhead: 7,
  reservationMinLeadMinutes: 60,
  reservationMaxHours: 5,
  reservationHoldMinutes: 15,
  reservationCancelDeadlineHours: 3,
  reservationCancelPenaltyPercent: 0,
  reservationNoShowGraceMinutes: 30,
  reservationInstructions:
    "لطفاً ۱۰ دقیقه قبل از زمان رزرو در مجموعه حاضر باشید.\n" +
    "کد رزرو را هنگام ورود به اپراتور اعلام کنید.\n" +
    "در صورت عدم حضور، بیعانه‌ی پرداختی سوخت می‌شود.\n" +
    "بیعانه هنگام ورود به کیف پول شما منتقل و از هزینه‌ی بازی کسر می‌شود.",
  reservationPaymentProvider: "mock",
  shopLat: 35.70340762864674,
  shopLng: 51.404765519400016,
  landingTagline: "تجربه‌ی بازی حرفه‌ای با کنسول‌های نسل جدید",
  instagram: "",
  siteUrl: "https://chkpnt.ir",
  paymentProvider: "daya",
  dayaPayKey: "", // set via env DAYA_PAY_KEY or the admin panel (never hard-coded in the repo)
  // Zibal sandbox merchant "zibal" works out of the box; replace with the real merchant ID.
  zibalEnabled: true,
  zibalMerchant: "zibal",
  pcposEnabled: false,
  pcposUsername: "",
  pcposPassword: "",
  pcposTerminalId: "",
  enamadId: "724359",
  enamadCode: "hurAtfvxC5B3nHhuljYPy3FAkF7m9U3j",
};

export async function getSettings(): Promise<ShopSettings> {
  const rows = await prisma.setting.findMany();
  const map: Record<string, string> = {};
  for (const r of rows) map[r.key] = r.value;

  const out: ShopSettings = { ...DEFAULTS };
  for (const k of Object.keys(DEFAULTS) as (keyof ShopSettings)[]) {
    const raw = map[k];
    if (raw == null) continue;
    try {
      (out as unknown as Record<string, unknown>)[k] = JSON.parse(raw);
    } catch {
      // ignore
    }
  }
  return out;
}

export async function updateSettings(patch: Partial<ShopSettings>): Promise<void> {
  const ops = Object.entries(patch).map(([key, value]) =>
    prisma.setting.upsert({
      where: { key },
      create: { key, value: JSON.stringify(value) },
      update: { value: JSON.stringify(value) },
    }),
  );
  await Promise.all(ops);
}
