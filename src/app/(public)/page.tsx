import Link from "next/link";
import { getSettings } from "@/lib/settings";
import { listBookablePlatforms } from "@/lib/reservations";
import { OrderLookupForm } from "@/components/public/OrderLookupForm";
import { LocationMap } from "@/components/public/LocationMap";
import { Logo } from "@/components/Logo";
import { toPersianDigits } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Landing() {
  const s = await getSettings();
  // Online booking is advertised only when it is on AND something is bookable.
  const platforms = s.reservationEnabled ? await listBookablePlatforms() : [];
  const canBook = platforms.length > 0;

  return (
    <div>
      {/* Hero */}
      <section className="relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-b from-brand/10 via-transparent to-transparent pointer-events-none" />
        <div className="max-w-6xl mx-auto px-4 pt-16 pb-12 text-center relative">
          <div className="flex justify-center mb-5">
            <Logo size={88} className="shadow-xl" />
          </div>
          <span className="badge-info mb-4 inline-flex">🎮 گیم‌نت حرفه‌ای</span>
          <h1 className="text-4xl sm:text-6xl font-extrabold leading-tight">{s.shopName}</h1>
          <p className="text-fg-muted text-lg sm:text-xl mt-4 max-w-2xl mx-auto">{s.landingTagline}</p>
          <div className="flex flex-wrap items-center justify-center gap-3 mt-8">
            {canBook ? (
              <>
                <Link href="/reserve" className="btn-primary h-12 px-8 text-base">رزرو آنلاین</Link>
                <a href="#pay" className="btn-secondary h-12 px-8 text-base">پرداخت سفارش</a>
              </>
            ) : (
              <a href="#pay" className="btn-primary h-12 px-8 text-base">پرداخت سفارش</a>
            )}
            <a href="#location" className="btn-secondary h-12 px-8 text-base">آدرس و تماس</a>
          </div>
        </div>
      </section>

      {/* Online booking in 3 steps */}
      {canBook && (
        <section id="reserve" className="max-w-6xl mx-auto px-4 py-10 scroll-mt-20">
          <div className="text-center mb-6">
            <h2 className="text-2xl font-bold">رزرو آنلاین در ۳ قدم</h2>
            <p className="text-fg-muted text-sm mt-1">بدون تماس تلفنی، سیستم و ساعت دلخواهتان را از قبل نگه دارید.</p>
          </div>
          <div className="grid sm:grid-cols-3 gap-4">
            <Step n={1} icon="🕹️" title="انتخاب دسته‌بندی" desc="پلی‌استیشن، کامپیوتر یا هر سیستمی که دوست دارید.">
              <div className="flex flex-wrap gap-1.5 mt-3">
                {platforms.map((p) => (
                  <Link key={p.id} href={`/reserve?platform=${p.id}`} className="badge-muted hover:text-brand">
                    {p.icon} {p.shortName}
                  </Link>
                ))}
              </div>
            </Step>
            <Step n={2} icon="🎮" title="انتخاب بازی" desc="بازی‌های نصب‌شده روی همان دسته را ببینید و بازی‌تان را انتخاب کنید." />
            <Step n={3} icon="⏰" title="انتخاب زمان" desc="ساعت‌های آزاد سیستم‌ها را ببینید، ساعت و تعداد نفرات را مشخص و رزرو کنید." />
          </div>
          <div className="text-center mt-6">
            <Link href="/reserve" className="btn-primary h-12 px-8 text-base">شروع رزرو</Link>
          </div>
        </section>
      )}

      {/* Pay order */}
      <section id="pay" className="max-w-3xl mx-auto px-4 py-10 scroll-mt-20">
        <div className="card p-6 sm:p-8">
          <div className="text-center mb-5">
            <div className="inline-flex h-12 w-12 rounded-2xl bg-success/15 text-success items-center justify-center mb-3">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" />
              </svg>
            </div>
            <h2 className="text-2xl font-bold">پرداخت آنلاین سفارش</h2>
            <p className="text-fg-muted text-sm mt-1">
              کد سفارش (شماره فاکتور) را که اپراتور به شما می‌دهد وارد کنید تا مبلغ و دکمه‌ی پرداخت نمایش داده شود.
            </p>
          </div>
          <OrderLookupForm />
        </div>
      </section>

      {/* Features */}
      <section className="max-w-6xl mx-auto px-4 py-10">
        <div className="grid sm:grid-cols-3 gap-4">
          <Feature icon="🕹️" title="کنسول‌های نسل جدید" desc="پلی‌استیشن ۵ با دسته‌های اورجینال و بازی‌های روز" />
          <Feature icon="⚡" title="تسویه سریع و شفاف" desc="محاسبه دقیقه‌ای زمان و فاکتور شفاف، پرداخت نقدی یا آنلاین" />
          <Feature icon="👥" title="بازی گروهی" desc="مناسب برای دورهمی دوستان با تعرفه‌ی منصفانه‌ی نفرات" />
        </div>
      </section>

      {/* Location */}
      <section id="location" className="max-w-6xl mx-auto px-4 py-10 scroll-mt-20">
        <h2 className="text-2xl font-bold mb-1">کجا هستیم؟</h2>
        <p className="text-fg-muted text-sm mb-6">
          منتظر حضور گرم شما هستیم —{" "}
          {canBook && (
            <>
              می‌توانید <Link href="/reserve" className="text-brand">آنلاین رزرو کنید</Link> یا{" "}
            </>
          )}
          برای رزرو با شماره{" "}
          <a href={`tel:${s.shopPhone}`} className="text-brand dir-ltr inline-block">{toPersianDigits(s.shopPhone)}</a>{" "}
          تماس بگیرید.
        </p>
        <LocationMap lat={s.shopLat} lng={s.shopLng} phone={s.shopPhone} address={s.shopAddress} />
      </section>
    </div>
  );
}

function Feature({ icon, title, desc }: { icon: string; title: string; desc: string }) {
  return (
    <div className="card p-6">
      <div className="text-3xl mb-3">{icon}</div>
      <h3 className="font-bold text-lg">{title}</h3>
      <p className="text-fg-muted text-sm mt-1">{desc}</p>
    </div>
  );
}

function Step({ n, icon, title, desc, children }: { n: number; icon: string; title: string; desc: string; children?: React.ReactNode }) {
  return (
    <div className="card p-6 relative">
      <span className="absolute top-4 left-4 h-7 w-7 rounded-full bg-brand/15 text-brand text-sm font-bold flex items-center justify-center tabular-nums">
        {toPersianDigits(n)}
      </span>
      <div className="text-3xl mb-3">{icon}</div>
      <h3 className="font-bold text-lg">{title}</h3>
      <p className="text-fg-muted text-sm mt-1">{desc}</p>
      {children}
    </div>
  );
}
