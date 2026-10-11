"use client";

import { useState, useTransition } from "react";
import { updateSettings, sendTestSms } from "@/actions/admin";
import type { ShopSettings } from "@/lib/settings";

export function SettingsForm({
  settings,
  mockGatewayAllowed,
}: {
  settings: ShopSettings;
  // Server-side mockGatewayAllowed(); shown in the reservation card when provided.
  mockGatewayAllowed?: boolean;
}) {
  const [pending, start] = useTransition();
  const [shopName, setShopName] = useState(settings.shopName);
  const [shopPhone, setShopPhone] = useState(settings.shopPhone);
  const [shopAddress, setShopAddress] = useState(settings.shopAddress);
  const [taxPercent, setTaxPercent] = useState(settings.taxPercent);
  const [enableSounds, setEnableSounds] = useState(settings.enableSounds);
  const [longSessionAlertMinutes, setLongAlert] = useState(settings.longSessionAlertMinutes);
  const [kavenegarApiKey, setKavenegarApiKey] = useState(settings.kavenegarApiKey);
  const [kavenegarSender, setKavenegarSender] = useState(settings.kavenegarSender);
  const [kavenegarOtpTemplate, setKavenegarOtpTemplate] = useState(settings.kavenegarOtpTemplate);
  const [resv, setResv] = useState<ReservationFields>({
    reservationEnabled: settings.reservationEnabled,
    reservationDepositPercent: settings.reservationDepositPercent,
    reservationOpenTime: settings.reservationOpenTime,
    reservationCloseTime: settings.reservationCloseTime,
    reservationDaysAhead: settings.reservationDaysAhead,
    reservationMinLeadMinutes: settings.reservationMinLeadMinutes,
    reservationMaxHours: settings.reservationMaxHours,
    reservationHoldMinutes: settings.reservationHoldMinutes,
    reservationCancelDeadlineHours: settings.reservationCancelDeadlineHours,
    reservationCancelPenaltyPercent: settings.reservationCancelPenaltyPercent,
    reservationNoShowGraceMinutes: settings.reservationNoShowGraceMinutes,
    reservationInstructions: settings.reservationInstructions,
  });
  const [shopLat, setShopLat] = useState(settings.shopLat);
  const [shopLng, setShopLng] = useState(settings.shopLng);
  const [landingTagline, setLandingTagline] = useState(settings.landingTagline);
  const [instagram, setInstagram] = useState(settings.instagram);
  const [siteUrl, setSiteUrl] = useState(settings.siteUrl);
  const [paymentProvider, setPaymentProvider] = useState(settings.paymentProvider);
  const [dayaPayKey, setDayaPayKey] = useState(settings.dayaPayKey);
  const [zibalMerchant, setZibalMerchant] = useState(settings.zibalMerchant);
  const [pcposEnabled, setPcposEnabled] = useState(settings.pcposEnabled);
  const [pcposUsername, setPcposUsername] = useState(settings.pcposUsername);
  const [pcposPassword, setPcposPassword] = useState(settings.pcposPassword);
  const [pcposTerminalId, setPcposTerminalId] = useState(settings.pcposTerminalId);
  const [enamadId, setEnamadId] = useState(settings.enamadId);
  const [enamadCode, setEnamadCode] = useState(settings.enamadCode);
  const [saved, setSaved] = useState(false);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaved(false);
    start(async () => {
      await updateSettings({
        shopName,
        shopPhone,
        shopAddress,
        taxPercent,
        enableSounds,
        longSessionAlertMinutes,
        kavenegarApiKey,
        kavenegarSender,
        kavenegarOtpTemplate,
        ...resv,
        shopLat,
        shopLng,
        landingTagline,
        instagram,
        siteUrl,
        paymentProvider,
        dayaPayKey,
        zibalMerchant,
        pcposEnabled,
        pcposUsername,
        pcposPassword,
        pcposTerminalId,
        enamadId,
        enamadCode,
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <section className="card p-6 space-y-4">
        <h2 className="font-semibold text-lg">اطلاعات مجموعه</h2>
        <div>
          <label className="label">نام مجموعه</label>
          <input className="input" value={shopName} onChange={(e) => setShopName(e.target.value)} />
        </div>
        <div>
          <label className="label">شماره تماس</label>
          <input
            className="input dir-ltr text-left"
            value={shopPhone}
            onChange={(e) => setShopPhone(e.target.value)}
          />
        </div>
        <div>
          <label className="label">آدرس</label>
          <textarea
            className="textarea"
            rows={2}
            value={shopAddress}
            onChange={(e) => setShopAddress(e.target.value)}
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">مالیات (٪)</label>
            <input
              type="number"
              className="input"
              value={taxPercent}
              onChange={(e) => setTaxPercent(+e.target.value || 0)}
            />
          </div>
          <div>
            <label className="label">هشدار سشن طولانی (دقیقه)</label>
            <input
              type="number"
              className="input"
              value={longSessionAlertMinutes}
              onChange={(e) => setLongAlert(+e.target.value || 0)}
            />
          </div>
        </div>
        <label className="flex items-center gap-2 cursor-pointer pt-2">
          <input
            type="checkbox"
            checked={enableSounds}
            onChange={(e) => setEnableSounds(e.target.checked)}
            className="h-4 w-4"
          />
          <span className="text-sm">فعال‌سازی صدای هشدار</span>
        </label>
      </section>

      <section className="card p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold text-lg">سرویس پیامک — کاوه‌نگار</h2>
            <p className="text-xs text-fg-muted mt-1">
              برای ارسال پیامک فاکتور، لینک پرداخت و اطلاع‌رسانی به مشتریان.
              کلید API را از پنل{" "}
              <a
                href="https://panel.kavenegar.com/Client/setting/account"
                target="_blank"
                rel="noopener"
                className="text-brand hover:underline"
              >
                kavenegar.com
              </a>{" "}
              دریافت کنید.
            </p>
          </div>
        </div>
        <div>
          <label className="label">Kavenegar API Key</label>
          <input
            type="text"
            className="input dir-ltr text-left font-mono text-xs"
            value={kavenegarApiKey}
            onChange={(e) => setKavenegarApiKey(e.target.value)}
            placeholder="مثلاً 4634594538..."
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        <div>
          <label className="label">شماره خط ارسال (Sender)</label>
          <input
            type="text"
            className="input dir-ltr text-left"
            value={kavenegarSender}
            onChange={(e) => setKavenegarSender(e.target.value)}
            placeholder="اختیاری، مثلاً 10004346"
          />
          <p className="text-xs text-fg-subtle mt-1">
            اگر خالی بماند از خط پیش‌فرض حساب کاوه‌نگار استفاده می‌شود.
          </p>
        </div>

        <div>
          <label className="label">قالب پیامک کد ورود مشتری (Verify Lookup)</label>
          <input
            type="text"
            className="input dir-ltr text-left"
            value={kavenegarOtpTemplate}
            onChange={(e) => setKavenegarOtpTemplate(e.target.value)}
            placeholder="اختیاری، مثلاً login-code"
            maxLength={100}
            autoComplete="off"
            spellCheck={false}
          />
          <p className="text-xs text-fg-subtle mt-1">
            نام قالب تأییدشده در پنل کاوه‌نگار (با متغیر <span className="font-mono">%token</span>). اگر خالی بماند، کد ورود
            مشتریان با پیامک معمولی ارسال می‌شود.
          </p>
        </div>

        <SmsTester apiKey={kavenegarApiKey} sender={kavenegarSender} />
      </section>

      <ReservationSettings value={resv} onChange={setResv} mockGatewayAllowed={mockGatewayAllowed} />

      <section className="card p-6 space-y-4">
        <div>
          <h2 className="font-semibold text-lg">صفحه‌ی فرود و موقعیت</h2>
          <p className="text-xs text-fg-muted mt-1">
            این اطلاعات در صفحه‌ی اصلی سایت (لندینگ) و بخش «کجا هستیم» نمایش داده می‌شود.
          </p>
        </div>
        <div>
          <label className="label">شعار صفحه اصلی</label>
          <input className="input" value={landingTagline} onChange={(e) => setLandingTagline(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">عرض جغرافیایی (Latitude)</label>
            <input
              type="number"
              step="0.0000001"
              className="input dir-ltr text-left"
              value={shopLat}
              onChange={(e) => setShopLat(+e.target.value || 0)}
            />
          </div>
          <div>
            <label className="label">طول جغرافیایی (Longitude)</label>
            <input
              type="number"
              step="0.0000001"
              className="input dir-ltr text-left"
              value={shopLng}
              onChange={(e) => setShopLng(+e.target.value || 0)}
            />
          </div>
        </div>
        <div>
          <label className="label">اینستاگرام (اختیاری)</label>
          <input
            className="input dir-ltr text-left"
            value={instagram}
            onChange={(e) => setInstagram(e.target.value)}
            placeholder="username"
          />
        </div>
        <a
          href="/"
          target="_blank"
          rel="noopener"
          className="btn-secondary text-sm inline-flex"
        >
          مشاهده‌ی صفحه اصلی ↗
        </a>
      </section>

      <section className="card p-6 space-y-4">
        <div>
          <h2 className="font-semibold text-lg">درگاه پرداخت آنلاین</h2>
          <p className="text-xs text-fg-muted mt-1">انتخاب درگاه پرداخت برای تسویه‌ی آنلاین فاکتورها.</p>
        </div>

        <div>
          <label className="label">درگاه فعال</label>
          <div className="grid grid-cols-3 gap-2">
            {[
              { id: "daya", label: "دایا" },
              { id: "zibal", label: "زیبال" },
              { id: "none", label: "غیرفعال" },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPaymentProvider(p.id)}
                className={`btn ${paymentProvider === p.id ? "bg-brand text-white" : "btn-secondary"}`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {paymentProvider === "daya" && (
          <div>
            <label className="label">کلید API درگاه دایا</label>
            <input
              className="input dir-ltr text-left font-mono text-xs"
              value={dayaPayKey}
              onChange={(e) => setDayaPayKey(e.target.value)}
              placeholder="pgk_live_…"
              autoComplete="off"
              spellCheck={false}
            />
            <p className="text-xs text-fg-subtle mt-1">
              اگر در متغیر محیطی سرور (<span className="font-mono">DAYA_PAY_KEY</span>) تنظیم شده باشد، همان اولویت دارد.
            </p>
          </div>
        )}

        {paymentProvider === "zibal" && (
          <div>
            <label className="label">شناسه مرچنت زیبال</label>
            <input
              className="input dir-ltr text-left font-mono"
              value={zibalMerchant}
              onChange={(e) => setZibalMerchant(e.target.value)}
              placeholder="zibal"
            />
          </div>
        )}

        <div>
          <label className="label">آدرس سایت (برای بازگشت از درگاه)</label>
          <input
            className="input dir-ltr text-left"
            value={siteUrl}
            onChange={(e) => setSiteUrl(e.target.value)}
            placeholder="https://chkpnt.ir"
          />
          <p className="text-xs text-fg-subtle mt-1">
            درگاه پس از پرداخت کاربر را به{" "}
            <span className="font-mono">
              {siteUrl || "https://chkpnt.ir"}
              {paymentProvider === "daya" ? "/pay/return" : "/pay/callback"}
            </span>{" "}
            برمی‌گرداند.
          </p>
        </div>
      </section>

      <section className="card p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-semibold text-lg">کارتخوان سامان‌کیش (PC-POS)</h2>
            <p className="text-xs text-fg-muted mt-1">
              اتصال به دستگاه کارتخوان مرکزی سامان‌کیش؛ مبلغ مستقیماً روی دستگاه ارسال می‌شود.
            </p>
          </div>
          <label className="flex items-center gap-2 text-sm shrink-0">
            <input
              type="checkbox"
              checked={pcposEnabled}
              onChange={(e) => setPcposEnabled(e.target.checked)}
              className="w-4 h-4"
            />
            فعال
          </label>
        </div>

        {pcposEnabled && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">نام کاربری</label>
                <input
                  className="input dir-ltr text-left font-mono text-xs"
                  value={pcposUsername}
                  onChange={(e) => setPcposUsername(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                />
              </div>
              <div>
                <label className="label">رمز عبور</label>
                <input
                  type="password"
                  className="input dir-ltr text-left font-mono text-xs"
                  value={pcposPassword}
                  onChange={(e) => setPcposPassword(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                />
              </div>
            </div>
            <div>
              <label className="label">شناسه ترمینال (Terminal ID)</label>
              <input
                className="input dir-ltr text-left font-mono"
                value={pcposTerminalId}
                onChange={(e) => setPcposTerminalId(e.target.value)}
                placeholder="مثلاً ۱۲۳۴۵۶۷۸"
                autoComplete="off"
                spellCheck={false}
              />
            </div>
            <p className="text-xs text-fg-subtle">
              این اطلاعات را سامان‌کیش هنگام فعال‌سازی کارتخوان مرکزی در اختیار شما قرار می‌دهد. پس از فعال‌سازی، روش
              «کارتخوان» در صفحه‌ی پرداخت مبلغ را روی دستگاه ارسال می‌کند.
            </p>
          </div>
        )}
      </section>

      <section className="card p-6 space-y-4">
        <div>
          <h2 className="font-semibold text-lg">نماد اعتماد الکترونیکی (اینماد)</h2>
          <p className="text-xs text-fg-muted mt-1">لوگوی اینماد در فوتر صفحه‌ی اصلی نمایش داده می‌شود.</p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">شناسه (id)</label>
            <input className="input dir-ltr text-left font-mono" value={enamadId} onChange={(e) => setEnamadId(e.target.value)} />
          </div>
          <div>
            <label className="label">کد (Code)</label>
            <input className="input dir-ltr text-left font-mono text-xs" value={enamadCode} onChange={(e) => setEnamadCode(e.target.value)} />
          </div>
        </div>
      </section>

      <div className="flex justify-between items-center pt-2">
        {saved && <span className="text-success text-sm">✓ ذخیره شد</span>}
        <button type="submit" disabled={pending} className="btn-primary mr-auto">
          {pending ? "..." : "ذخیره تنظیمات"}
        </button>
      </div>
    </form>
  );
}

type ReservationFields = Pick<
  ShopSettings,
  | "reservationEnabled"
  | "reservationDepositPercent"
  | "reservationOpenTime"
  | "reservationCloseTime"
  | "reservationDaysAhead"
  | "reservationMinLeadMinutes"
  | "reservationMaxHours"
  | "reservationHoldMinutes"
  | "reservationCancelDeadlineHours"
  | "reservationCancelPenaltyPercent"
  | "reservationNoShowGraceMinutes"
  | "reservationInstructions"
>;

type NumericField = {
  [K in keyof ReservationFields]: ReservationFields[K] extends number ? K : never;
}[keyof ReservationFields];

// "رزرو آنلاین و بیعانه" card. Ranges are clamped again on the server (updateSettings).
function ReservationSettings({
  value: v,
  onChange,
  mockGatewayAllowed,
}: {
  value: ReservationFields;
  onChange: (v: ReservationFields) => void;
  mockGatewayAllowed?: boolean;
}) {
  const set = <K extends keyof ReservationFields>(k: K, val: ReservationFields[K]) => onChange({ ...v, [k]: val });
  const num = (k: NumericField, label: string, min: number, max: number, hint?: string, step = 1) => (
    <div>
      <label className="label">{label}</label>
      <input
        type="number"
        className="input"
        min={min}
        max={max}
        step={step}
        value={v[k]}
        onChange={(e) => set(k, +e.target.value || 0)}
      />
      {hint && <p className="text-xs text-fg-subtle mt-1">{hint}</p>}
    </div>
  );

  return (
    <section className="card p-6 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold text-lg">رزرو آنلاین و بیعانه</h2>
          <p className="text-xs text-fg-muted mt-1">
            مشتریان از سایت دستگاه و ساعت رزرو می‌کنند و درصدی از هزینه را به‌عنوان بیعانه می‌پردازند. بازی‌ها و
            دسته‌بندی سیستم‌ها در بخش «بازی‌ها و پلتفرم‌ها» تعریف می‌شوند.
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm shrink-0">
          <input
            type="checkbox"
            checked={v.reservationEnabled}
            onChange={(e) => set("reservationEnabled", e.target.checked)}
            className="w-4 h-4"
          />
          فعال
        </label>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label">ساعت شروع رزرو</label>
          <input
            type="time"
            className="input dir-ltr text-left"
            value={v.reservationOpenTime}
            onChange={(e) => set("reservationOpenTime", e.target.value)}
          />
        </div>
        <div>
          <label className="label">ساعت پایان رزرو</label>
          <input
            type="time"
            className="input dir-ltr text-left"
            value={v.reservationCloseTime}
            onChange={(e) => set("reservationCloseTime", e.target.value)}
          />
        </div>
      </div>
      <p className="text-xs text-fg-subtle -mt-2">
        اگر ساعت پایان کوچک‌تر یا مساوی ساعت شروع باشد، تا بامداد روز بعد ادامه دارد (مثلاً ۱۰:۰۰ تا ۰۲:۰۰).
      </p>

      <div className="grid grid-cols-2 gap-3">
        {num("reservationDepositPercent", "درصد بیعانه", 0, 100, "۰ = بدون بیعانه؛ برای هر دستگاه قابل تغییر است.")}
        {num("reservationDaysAhead", "رزرو تا چند روز آینده", 1, 30)}
        {num("reservationMinLeadMinutes", "حداقل فاصله تا شروع (دقیقه)", 0, 1440)}
        {num("reservationMaxHours", "حداکثر ساعت هر رزرو", 1, 12)}
        {num("reservationHoldMinutes", "مهلت پرداخت بیعانه (دقیقه)", 5, 60)}
        {num("reservationNoShowGraceMinutes", "مهلت ثبت عدم حضور (دقیقه)", 0, 1440, "پس از شروع رزرو.")}
        {num("reservationCancelDeadlineHours", "مهلت لغو تا چند ساعت قبل", 0, 720, undefined, 0.5)}
        {num("reservationCancelPenaltyPercent", "جریمه‌ی لغو (٪ بیعانه)", 0, 100, "باقی بیعانه عودت داده می‌شود.")}
      </div>

      <div>
        <label className="label">توضیحات و قوانین رزرو</label>
        <textarea
          className="textarea"
          rows={4}
          maxLength={2000}
          value={v.reservationInstructions}
          onChange={(e) => set("reservationInstructions", e.target.value)}
        />
        <p className="text-xs text-fg-subtle mt-1">در صفحه‌ی تأیید و جزئیات رزرو به مشتری نمایش داده می‌شود.</p>
      </div>

      <div className="bg-bg-subtle rounded-xl p-3 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-medium">درگاه پرداخت بیعانه</span>
          <span className="badge-warning">درگاه آزمایشی</span>
        </div>
        <p className="text-xs text-fg-muted">
          فعلاً فقط درگاه آزمایشی فعال است و هیچ مبلغی واقعاً کسر نمی‌شود؛ بیعانه‌های آن با برچسب «پرداخت آزمایشی»
          نمایش داده می‌شوند و به کیف پول منتقل نمی‌شوند. روی سرور اصلی (production) درگاه آزمایشی فقط با متغیر
          محیطی <span className="font-mono dir-ltr inline-block">ALLOW_MOCK_GATEWAY=1</span> کار می‌کند؛ در غیر این
          صورت درصد بیعانه را ۰ بگذارید.
        </p>
        {mockGatewayAllowed !== undefined && (
          <p className={`text-xs ${mockGatewayAllowed ? "text-success" : "text-danger"}`}>
            {mockGatewayAllowed
              ? "✓ درگاه آزمایشی روی این سرور فعال است."
              : "درگاه آزمایشی روی این سرور غیرفعال است؛ رزروهای دارای بیعانه قابل پرداخت نیستند."}
          </p>
        )}
      </div>
    </section>
  );
}

function SmsTester({ apiKey, sender }: { apiKey: string; sender: string }) {
  const [testPhone, setTestPhone] = useState("");
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; msg: string } | null>(null);

  function handle() {
    setResult(null);
    if (!apiKey) {
      setResult({ ok: false, msg: "ابتدا API Key را وارد و ذخیره کنید." });
      return;
    }
    if (!testPhone) {
      setResult({ ok: false, msg: "شماره موبایل را وارد کنید." });
      return;
    }
    start(async () => {
      const r = await sendTestSms(testPhone);
      setResult(
        r.ok
          ? { ok: true, msg: `✓ ارسال شد${r.messageId ? ` (id: ${r.messageId})` : ""}` }
          : { ok: false, msg: translateKavenegarError(r) },
      );
    });
  }

  return (
    <div className="bg-bg-subtle rounded-xl p-3 space-y-2">
      <div className="text-sm font-medium">تست ارسال</div>
      <div className="flex gap-2">
        <input
          type="text"
          className="input flex-1 dir-ltr text-left"
          placeholder="09..."
          value={testPhone}
          onChange={(e) => setTestPhone(e.target.value)}
        />
        <button
          type="button"
          onClick={handle}
          disabled={pending}
          className="btn-secondary"
        >
          {pending ? "..." : "ارسال تست"}
        </button>
      </div>
      {result && (
        <div className={`text-xs ${result.ok ? "text-success" : "text-danger"}`}>
          {result.msg}
        </div>
      )}
      <div className="text-xs text-fg-subtle">
        برای تست بدون ذخیره، ابتدا تنظیمات بالا را ذخیره کنید سپس تست بزنید.
      </div>
      {!sender && apiKey && (
        <div className="text-xs text-warning">
          اگر در پنل کاوه‌نگار خط پیش‌فرض ندارید، حتماً Sender را پر کنید.
        </div>
      )}
    </div>
  );
}

function translateKavenegarError(r: { error?: string; status: number }): string {
  if (!r.error) return `خطا (${r.status})`;
  const map: Record<string, string> = {
    NO_PHONE: "شماره موبایل وارد نشده",
    MISSING_API_KEY: "کلید API تنظیم نشده",
    INVOICE_NOT_FOUND: "فاکتور یافت نشد",
  };
  if (map[r.error]) return map[r.error];
  // Kavenegar status codes
  const codes: Record<number, string> = {
    400: "پارامتر ارسالی نامعتبر است",
    401: "حساب غیرفعال است",
    402: "عملیات با خطا مواجه شد",
    403: "API Key نامعتبر است",
    404: "متد یافت نشد",
    405: "متد GET/POST اشتباه است",
    406: "پارامترهای اجباری ارسال نشده",
    407: "محتوای پیامک قابل ارسال نیست",
    409: "سرور قادر به پاسخگویی نیست",
    411: "گیرنده نامعتبر است",
    412: "فرستنده نامعتبر است",
    414: "حجم درخواست بیش از حد مجاز",
    418: "اعتبار شما کافی نیست",
    422: "داده‌ها قابل پردازش نیستند",
    424: "الگو پیدا نشد",
    426: "استفاده از این متد نیازمند اشتراک ویژه است",
    428: "ارسال کد در این متد مجاز نیست",
  };
  if (codes[r.status]) return codes[r.status];
  return r.error;
}
