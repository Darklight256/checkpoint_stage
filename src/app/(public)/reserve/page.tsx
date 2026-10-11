import Link from "next/link";
import { getSettings } from "@/lib/settings";
import { requireCustomerPage } from "@/lib/customer-auth";
import { getAvailability, listBookablePlatforms, listPlatformGames, type BookablePlatform } from "@/lib/reservations";
import { cn } from "@/lib/cn";
import { toLatinDigits, toPersianDigits } from "@/lib/format";
import { ReserveSteps, reserveHref } from "@/components/reserve/ReserveSteps";
import { GameGrid } from "@/components/reserve/GameGrid";
import { SlotPicker } from "@/components/reserve/SlotPicker";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

// Booking wizard driven by ?platform=&game=&date=&players= (§6, §10.11).
// Server-rendered steps; only the slot picker + summary bar are client-side.
export default async function ReservePage(props: { searchParams: Promise<SearchParams> }) {
  const sp = await props.searchParams;
  const platformId = one(sp.platform);
  const gameId = one(sp.game);
  const date = one(sp.date);
  const players = parseInt(toLatinDigits(one(sp.players)), 10) || null;

  const settings = await getSettings();
  if (!settings.reservationEnabled) {
    return (
      <Notice icon="🕹️" title="رزرو آنلاین موقتاً غیرفعال است" phone={settings.shopPhone}>
        <Link href="/" className="btn-secondary">بازگشت به صفحه اصلی</Link>
      </Notice>
    );
  }
  const customer = await requireCustomerPage(reserveHref({ platform: platformId, game: gameId, date, players }));

  // Step 1 — platform
  const platforms = await listBookablePlatforms();
  const platform = platforms.find((p) => p.id === platformId);
  if (!platform) {
    if (platforms.length === 0) {
      return (
        <Notice icon="🎮" title="هنوز سیستمی برای رزرو آنلاین آماده نشده است" phone={settings.shopPhone}>
          <Link href="/" className="btn-secondary">بازگشت به صفحه اصلی</Link>
        </Notice>
      );
    }
    return (
      <Frame step={1}>
        <h2 className="font-semibold">دسته‌بندی سیستم را انتخاب کنید</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {platforms.map((p) => (
            <Link
              key={p.id}
              href={reserveHref({ platform: p.id })}
              className="card p-4 hover:border-brand hover:shadow-lg transition-all animate-fade_in"
            >
              <div
                className="h-12 w-12 rounded-2xl flex items-center justify-center text-2xl mb-3"
                style={{ background: p.color + "26" }}
              >
                {p.icon || "🎮"}
              </div>
              <div className="font-bold">{p.name}</div>
              <div className="text-xs text-fg-muted mt-0.5">
                {toPersianDigits(p.deviceCount)} سیستم، {toPersianDigits(p.gameCount)} بازی
              </div>
            </Link>
          ))}
        </div>
      </Frame>
    );
  }

  // Step 2 — game
  const games = await listPlatformGames(platform.id);
  const game = games.find((g) => g.id === gameId);
  if (!game) {
    return (
      <Frame step={2} hrefs={["/reserve"]}>
        <Chosen platform={platform} />
        <h2 className="font-semibold">بازی را انتخاب کنید</h2>
        {games.length === 0 ? (
          <div className="card p-8 text-center text-sm text-fg-muted">فعلاً بازی قابل رزروی برای این دسته‌بندی نیست.</div>
        ) : (
          <GameGrid
            color={platform.color}
            games={games.map((g) => ({
              id: g.id,
              title: g.title,
              genre: g.genre,
              coverImage: g.coverImage,
              meta: `تا ${toPersianDigits(g.playersCap)} نفر، ${toPersianDigits(g.deviceCount)} سیستم`,
              href: reserveHref({ platform: platform.id, game: g.id }),
            }))}
          />
        )}
      </Frame>
    );
  }

  // Step 3 — date, players, device + hours
  const hrefs = ["/reserve", reserveHref({ platform: platform.id })];
  const avail = await getAvailability({ platformId: platform.id, gameId: game.id, date: date || null, players }, new Date(), customer.id);
  if (!avail.ok) {
    return (
      <Frame step={3} hrefs={hrefs}>
        <Chosen platform={platform} game={game} />
        <div className="card p-8 text-center space-y-4">
          <p className="text-fg-muted">{avail.error}</p>
          <Link href={hrefs[1]} className="btn-secondary">انتخاب بازی دیگر</Link>
        </div>
      </Frame>
    );
  }

  const at = (d: string, n = avail.players) => reserveHref({ platform: platform.id, game: game.id, date: d, players: n });
  const order = avail.dates.map((d) => d.date);
  const current = order.indexOf(avail.date);
  const nextFree =
    avail.freeDates.find((d) => order.indexOf(d) > current) ?? avail.freeDates.find((d) => d !== avail.date);
  const free = avail.devices.filter((d) => d.freeCount > 0);
  const full = avail.devices.filter((d) => d.freeCount === 0);

  const fullList = full.length > 0 && (
    <details className="card p-4">
      <summary className="cursor-pointer text-sm font-medium text-fg-muted">
        سیستم‌های پر ({toPersianDigits(full.length)})
      </summary>
      <ul className="mt-3 space-y-2">
        {full.map((d) => (
          <li key={d.id} className="flex items-center gap-2 text-sm">
            <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: d.color }} />
            <span className="truncate">{d.name}</span>
            <span className="text-xs text-fg-subtle mr-auto shrink-0">بدون ساعت آزاد در این روز</span>
          </li>
        ))}
      </ul>
    </details>
  );

  return (
    <Frame step={3} hrefs={hrefs}>
      <Chosen platform={platform} game={game} />

      <div className="flex gap-2 overflow-x-auto -mx-4 px-4 pb-1" aria-label="انتخاب روز">
        {avail.dates.map((d) => {
          const active = d.date === avail.date;
          const hasFree = avail.freeDates.includes(d.date);
          const isFull = avail.fullDates.includes(d.date);
          return (
            <Link
              key={d.date}
              href={at(d.date)}
              scroll={false}
              aria-current={active ? "date" : undefined}
              className={cn(
                "shrink-0 rounded-xl border px-3 py-2 text-center transition-colors",
                active ? "bg-brand border-brand text-white" : "bg-bg-card border-border hover:border-brand",
                !hasFree && !active && "opacity-60",
              )}
            >
              <div className="text-[10px] opacity-80 h-4">{isFull ? "تکمیل" : d.isToday ? "امروز" : ""}</div>
              <div className="text-sm font-medium whitespace-nowrap">{d.label}</div>
            </Link>
          );
        })}
      </div>

      <div className="card p-4 flex items-center justify-between gap-3">
        <div>
          <div className="text-sm font-medium">تعداد نفرات</div>
          <div className="text-xs text-fg-muted">حداکثر {toPersianDigits(avail.playersCap)} نفر برای این بازی</div>
        </div>
        <div className="flex items-center gap-2">
          <StepButton href={avail.players < avail.playersCap ? at(avail.date, avail.players + 1) : null} label="افزایش نفرات">
            +
          </StepButton>
          <span className="w-8 text-center text-lg font-bold tabular-nums">{toPersianDigits(avail.players)}</span>
          <StepButton href={avail.players > 1 ? at(avail.date, avail.players - 1) : null} label="کاهش نفرات">
            −
          </StepButton>
        </div>
      </div>

      {free.length === 0 ? (
        <>
          <div className="card p-8 text-center space-y-4">
            <div className="text-4xl">📅</div>
            <div className="font-semibold">برای این روز سیستم آزادی نیست</div>
            {nextFree ? (
              <Link href={at(nextFree)} scroll={false} className="btn-primary">
                رفتن به {avail.dates[order.indexOf(nextFree)].label}
              </Link>
            ) : (
              <p className="text-sm text-fg-muted">در روزهای پیش رو زمان آزادی برای این بازی نیست.</p>
            )}
          </div>
          {fullList}
        </>
      ) : (
        <SlotPicker
          key={`${avail.date}|${avail.players}`}
          devices={free.map((d) => ({
            id: d.id,
            name: d.name,
            label: d.label,
            color: d.color,
            meta: `${d.category === "vip" ? "🌟 VIP، " : ""}تا ${toPersianDigits(d.maxPlayers)} نفر، ${toPersianDigits(d.freeCount)} ساعت آزاد`,
            slots: d.slots,
          }))}
          gameId={game.id}
          players={avail.players}
          playersLabel={`${toPersianDigits(avail.players)} نفر`}
          dateLabel={avail.dates[current]?.label ?? ""}
          maxHours={avail.maxHours}
          hint={`برای یک ساعت روی ساعت شروع بزنید؛ برای چند ساعت، آخرین ساعتِ بازی را هم روی همان سیستم بزنید (مثلاً برای ۱۴ تا ۱۷: ۱۴:۰۰ و ۱۶:۰۰؛ حداکثر ${toPersianDigits(avail.maxHours)} ساعت).`}
        >
          {fullList}
        </SlotPicker>
      )}
    </Frame>
  );
}

function Frame({ step, hrefs, children }: { step: 1 | 2 | 3; hrefs?: string[]; children: React.ReactNode }) {
  return (
    <div className="max-w-3xl mx-auto px-4 py-6 space-y-5">
      <div className="space-y-3">
        <h1 className="text-2xl font-bold">رزرو آنلاین</h1>
        <ReserveSteps current={step} hrefs={hrefs} />
      </div>
      {children}
    </div>
  );
}

// The picks so far, each a link back to change it.
function Chosen({ platform, game }: { platform: BookablePlatform; game?: { title: string } }) {
  const chip = "inline-flex items-center gap-1.5 rounded-full border border-border bg-bg-card px-3 py-1 text-sm hover:border-brand";
  return (
    <div className="flex flex-wrap gap-2">
      <Link href="/reserve" className={chip}>
        <span>{platform.icon || "🎮"}</span>
        <span className="font-medium">{platform.name}</span>
        <span className="text-xs text-fg-subtle">تغییر</span>
      </Link>
      {game && (
        <Link href={reserveHref({ platform: platform.id })} className={chip}>
          <span className="font-medium">{game.title}</span>
          <span className="text-xs text-fg-subtle">تغییر</span>
        </Link>
      )}
    </div>
  );
}

function StepButton({ href, label, children }: { href: string | null; label: string; children: React.ReactNode }) {
  return href ? (
    <Link href={href} scroll={false} className="btn-secondary btn-icon text-lg" aria-label={label}>
      {children}
    </Link>
  ) : (
    <span className="btn-secondary btn-icon text-lg opacity-40 cursor-not-allowed" aria-disabled aria-label={label}>
      {children}
    </span>
  );
}

function Notice({ icon, title, phone, children }: { icon: string; title: string; phone: string; children?: React.ReactNode }) {
  return (
    <div className="max-w-xl mx-auto px-4 py-16 text-center">
      <div className="text-5xl mb-3">{icon}</div>
      <h1 className="text-2xl font-bold">{title}</h1>
      {phone && (
        <p className="text-fg-muted mt-2">
          برای رزرو با شماره{" "}
          <a href={`tel:${phone}`} className="text-brand dir-ltr inline-block">{toPersianDigits(phone)}</a>{" "}
          تماس بگیرید.
        </p>
      )}
      <div className="mt-6">{children}</div>
    </div>
  );
}
