"use client";

// /admin/games: platforms ("دسته‌بندی سیستم") and games, plus which device has
// which game installed. Used by the online reservation wizard.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "../Modal";
import { cn } from "@/lib/cn";
import { toPersianDigits } from "@/lib/format";
import { COLORS } from "./DeviceManager";
import {
  createPlatform,
  updatePlatform,
  deletePlatform,
  createGame,
  updateGame,
  deleteGame,
  setGameDevices,
} from "@/actions/catalog";

type Platform = {
  id: string;
  name: string;
  shortName: string;
  icon: string | null;
  color: string;
  sortOrder: number;
  active: boolean;
  tariffId: string | null;
  deviceCount: number;
};

type Game = {
  id: string;
  title: string;
  genre: string | null;
  description: string | null;
  coverImage: string | null;
  maxPlayers: number | null;
  sortOrder: number;
  active: boolean;
  deviceIds: string[];
};

type Device = { id: string; name: string; label: string; color: string; platformId: string | null; active: boolean };
type Tariff = { id: string; name: string };

const ICONS = ["🎮", "🕹️", "💻", "🥽", "🏎️", "⚽", "🎯", "👾"];

export function GameCatalogManager({
  platforms,
  games,
  devices,
  tariffs,
}: {
  platforms: Platform[];
  games: Game[];
  devices: Device[];
  tariffs: Tariff[];
}) {
  const router = useRouter();
  const [, start] = useTransition();
  const [platformForm, setPlatformForm] = useState<Platform | "new" | null>(null);
  const [gameForm, setGameForm] = useState<Game | "new" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const platformOf = (d: Device) => platforms.find((p) => p.id === d.platformId);

  function removePlatform(p: Platform) {
    if (!confirm(`دسته‌بندی «${p.name}» حذف شود؟ دستگاه‌های آن بدون دسته‌بندی می‌شوند.`)) return;
    start(async () => {
      const r = await deletePlatform(p.id);
      setNotice(r.ok ? null : r.error);
      router.refresh();
    });
  }

  function removeGame(g: Game) {
    if (!confirm(`بازی «${g.title}» حذف شود؟`)) return;
    start(async () => {
      const r = await deleteGame(g.id);
      if (!r.ok) setNotice(r.error);
      else setNotice(r.deactivated ? `«${g.title}» در رزروها استفاده شده است؛ به‌جای حذف، غیرفعال شد.` : null);
      router.refresh();
    });
  }

  function saved() {
    setPlatformForm(null);
    setGameForm(null);
    router.refresh();
  }

  return (
    <div className="space-y-8">
      {notice && (
        <div className="bg-info/10 text-info rounded-xl px-3 py-2 text-sm flex justify-between gap-2">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} aria-label="بستن">✕</button>
        </div>
      )}

      {/* Platforms */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">دسته‌بندی سیستم‌ها</h2>
          <button onClick={() => setPlatformForm("new")} className="btn-primary">
            + دسته‌بندی جدید
          </button>
        </div>
        {platforms.length === 0 ? (
          <div className="card p-10 text-center text-fg-muted">
            هنوز دسته‌بندی‌ای تعریف نشده. مثلاً «پلی‌استیشن ۵» با نام کوتاه PS5.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {platforms.map((p) => (
              <div key={p.id} className={cn("card p-4 flex items-center gap-3", !p.active && "opacity-60")}>
                <div
                  className="h-12 w-12 rounded-xl flex items-center justify-center text-2xl shrink-0"
                  style={{ background: `${p.color}26`, color: p.color }}
                >
                  {p.icon || p.shortName.charAt(0)}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-semibold break-words min-w-0">{p.name}</span>
                    {!p.active && <span className="badge-danger">غیرفعال</span>}
                  </div>
                  <div className="text-xs text-fg-muted">
                    <span className="dir-ltr inline-block">{p.shortName}</span>، {toPersianDigits(p.deviceCount)} دستگاه
                    {p.tariffId && <>، {tariffs.find((t) => t.id === p.tariffId)?.name ?? "تعرفه‌ی غیرفعال"}</>}
                  </div>
                </div>
                <div className="flex flex-col gap-1 shrink-0">
                  <button onClick={() => setPlatformForm(p)} className="btn-secondary text-xs px-3 py-1.5">
                    ویرایش
                  </button>
                  <button onClick={() => removePlatform(p)} className="btn-ghost text-danger text-xs px-3 py-1.5">
                    حذف
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Games */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">بازی‌ها</h2>
          <button onClick={() => setGameForm("new")} className="btn-primary">
            + بازی جدید
          </button>
        </div>
        {games.length === 0 ? (
          <div className="card p-10 text-center text-fg-muted">هنوز بازی‌ای تعریف نشده.</div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {games.map((g) => {
              const linked = devices.filter((d) => g.deviceIds.includes(d.id));
              const shortNames = Array.from(
                new Set(linked.map((d) => platformOf(d)?.shortName).filter((x): x is string => !!x)),
              );
              return (
                <div key={g.id} className={cn("card overflow-hidden flex flex-col", !g.active && "opacity-60")}>
                  <Cover src={g.coverImage} title={g.title} className="h-32 w-full" />
                  <div className="p-3 flex-1 flex flex-col gap-1">
                    <div className="font-semibold text-sm leading-snug">{g.title}</div>
                    <div className="text-xs text-fg-muted">
                      {[g.genre, g.maxPlayers ? `تا ${toPersianDigits(g.maxPlayers)} نفر` : null]
                        .filter(Boolean)
                        .join("، ") || "—"}
                    </div>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {!g.active && <span className="badge-danger">غیرفعال</span>}
                      {linked.length === 0 ? (
                        <span className="badge-warning">روی هیچ دستگاهی نیست</span>
                      ) : (
                        <span className="badge-muted">
                          {toPersianDigits(linked.length)} دستگاه
                          {shortNames.length > 0 && <span className="dir-ltr">({shortNames.join(", ")})</span>}
                        </span>
                      )}
                    </div>
                    <div className="flex gap-1.5 mt-auto pt-2">
                      <button onClick={() => setGameForm(g)} className="btn-secondary text-xs px-3 py-1.5 flex-1">
                        ویرایش
                      </button>
                      <button onClick={() => removeGame(g)} className="btn-ghost text-danger text-xs px-3 py-1.5">
                        حذف
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {platformForm && (
        <PlatformForm
          platform={platformForm === "new" ? null : platformForm}
          nextSort={Math.max(0, ...platforms.map((p) => p.sortOrder)) + 1}
          tariffs={tariffs}
          onClose={() => setPlatformForm(null)}
          onSaved={saved}
        />
      )}
      {gameForm && (
        <GameForm
          game={gameForm === "new" ? null : gameForm}
          nextSort={Math.max(0, ...games.map((g) => g.sortOrder)) + 1}
          platforms={platforms}
          devices={devices}
          onClose={() => setGameForm(null)}
          onSaved={saved}
        />
      )}
    </div>
  );
}

function Cover({ src, title, className }: { src: string | null; title: string; className?: string }) {
  if (src) {
    return <img src={src} alt={title} className={cn("object-cover bg-bg-subtle", className)} />;
  }
  return (
    <div className={cn("bg-brand/10 text-brand flex items-center justify-center text-3xl font-bold", className)}>
      {title.trim().charAt(0) || "?"}
    </div>
  );
}

function ErrorLine({ error }: { error: string | null }) {
  if (!error) return null;
  return <div className="bg-danger/10 text-danger rounded-xl px-3 py-2 text-sm">{error}</div>;
}

function FormButtons({ onClose, pending, disabled, onSubmit }: {
  onClose: () => void;
  pending: boolean;
  disabled: boolean;
  onSubmit: () => void;
}) {
  return (
    <div className="flex gap-2 pt-2">
      <button onClick={onClose} className="btn-secondary flex-1">انصراف</button>
      <button onClick={onSubmit} disabled={pending || disabled} className="btn-primary flex-[2]">
        {pending ? "..." : "ذخیره"}
      </button>
    </div>
  );
}

function PlatformForm({
  platform,
  nextSort,
  tariffs,
  onClose,
  onSaved,
}: {
  platform: Platform | null;
  nextSort: number;
  tariffs: Tariff[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(platform?.name ?? "");
  const [shortName, setShortName] = useState(platform?.shortName ?? "");
  const [icon, setIcon] = useState(platform ? platform.icon ?? "" : ICONS[0]);
  const [color, setColor] = useState(platform?.color ?? COLORS[0]);
  const [sortOrder, setSortOrder] = useState(platform?.sortOrder ?? nextSort);
  const [tariffId, setTariffId] = useState(platform?.tariffId ?? "");
  const [active, setActive] = useState(platform?.active ?? true);

  function submit() {
    setError(null);
    const input = {
      name,
      shortName,
      icon: icon.trim() || null,
      color,
      sortOrder: Math.max(0, Math.round(sortOrder) || 0),
      active,
      tariffId: tariffId || null,
    };
    start(async () => {
      const r = platform ? await updatePlatform(platform.id, input) : await createPlatform(input);
      if (!r.ok) return setError(r.error);
      onSaved();
    });
  }

  return (
    <Modal open onClose={onClose} title={platform ? "ویرایش دسته‌بندی" : "دسته‌بندی جدید"} size="md">
      <div className="space-y-3">
        <div className="grid grid-cols-3 gap-3">
          <div className="col-span-2">
            <label className="label">نام</label>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="پلی‌استیشن ۵" />
          </div>
          <div>
            <label className="label">نام کوتاه</label>
            <input
              className="input dir-ltr text-left"
              value={shortName}
              onChange={(e) => setShortName(e.target.value)}
              placeholder="PS5"
              maxLength={12}
            />
          </div>
        </div>
        <div>
          <label className="label">آیکون</label>
          <div className="flex flex-wrap items-center gap-1.5">
            {ICONS.map((i) => (
              <button
                key={i}
                type="button"
                onClick={() => setIcon(i)}
                className={cn(
                  "h-9 w-9 rounded-lg border-2 text-lg",
                  icon === i ? "border-brand bg-brand/10" : "border-border",
                )}
              >
                {i}
              </button>
            ))}
            <input
              className="input w-20 text-center"
              value={icon}
              onChange={(e) => setIcon(e.target.value)}
              maxLength={16}
              aria-label="آیکون دلخواه"
            />
          </div>
        </div>
        <div>
          <label className="label">رنگ</label>
          <div className="flex flex-wrap gap-2">
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setColor(c)}
                className={`h-9 w-9 rounded-lg border-2 ${color === c ? "border-fg" : "border-transparent"}`}
                style={{ background: c }}
              />
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">ترتیب نمایش</label>
            <input
              type="number"
              className="input"
              min={0}
              value={sortOrder}
              onChange={(e) => setSortOrder(+e.target.value || 0)}
            />
          </div>
          <div>
            <label className="label">تعرفه‌ی محاسبه</label>
            <select className="select" value={tariffId} onChange={(e) => setTariffId(e.target.value)}>
              <option value="">تعرفه‌ی پیش‌فرض</option>
              {tariffs.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-4 w-4" />
          <span className="text-sm">فعال (نمایش در رزرو آنلاین)</span>
        </label>
        <ErrorLine error={error} />
        <FormButtons onClose={onClose} pending={pending} disabled={!name.trim() || !shortName.trim()} onSubmit={submit} />
      </div>
    </Modal>
  );
}

// Downscale an uploaded image to ≤ maxSide px and re-encode as a JPEG data URL
// small enough for the server's 300 KB cover limit.
async function downscaleImage(file: File, maxSide = 480): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("decode"));
      i.src = url;
    });
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas");
    ctx.fillStyle = "#ffffff"; // JPEG has no alpha
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    for (const q of [0.85, 0.7, 0.5]) {
      const data = canvas.toDataURL("image/jpeg", q);
      if (data.length <= 390_000) return data; // ≈ 290 KB decoded
    }
    throw new Error("size");
  } finally {
    URL.revokeObjectURL(url);
  }
}

function GameForm({
  game,
  nextSort,
  platforms,
  devices,
  onClose,
  onSaved,
}: {
  game: Game | null;
  nextSort: number;
  platforms: Platform[];
  devices: Device[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState(game?.title ?? "");
  const [genre, setGenre] = useState(game?.genre ?? "");
  const [description, setDescription] = useState(game?.description ?? "");
  const [maxPlayers, setMaxPlayers] = useState(game?.maxPlayers ? String(game.maxPlayers) : "");
  const [sortOrder, setSortOrder] = useState(game?.sortOrder ?? nextSort);
  const [active, setActive] = useState(game?.active ?? true);
  const [cover, setCover] = useState(game?.coverImage ?? "");
  const [coverBusy, setCoverBusy] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set(game?.deviceIds ?? []));
  // Set after a create, so a failed device-link step doesn't create a duplicate on retry.
  const [createdId, setCreatedId] = useState<string | null>(null);

  const groups = [
    ...platforms.map((p) => ({
      key: p.id,
      title: `${p.icon ? p.icon + " " : ""}${p.name}`,
      devices: devices.filter((d) => d.platformId === p.id),
    })),
    {
      key: "none",
      title: "بدون دسته‌بندی",
      devices: devices.filter((d) => !d.platformId || !platforms.some((p) => p.id === d.platformId)),
    },
  ].filter((g) => g.devices.length > 0);

  function toggle(ids: string[], on: boolean) {
    setSelected((cur) => {
      const next = new Set(cur);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    setCoverBusy(true);
    try {
      setCover(await downscaleImage(file));
    } catch {
      setError("این تصویر قابل استفاده نیست؛ یک فایل PNG/JPEG/WEBP دیگر انتخاب کنید.");
    } finally {
      setCoverBusy(false);
    }
  }

  function submit() {
    setError(null);
    const mp = maxPlayers.trim() === "" ? null : Number(maxPlayers);
    if (mp !== null && (!Number.isInteger(mp) || mp < 1 || mp > 12)) {
      return setError("حداکثر بازیکن باید عددی بین ۱ تا ۱۲ باشد (یا خالی).");
    }
    const input = {
      title,
      genre: genre.trim() || null,
      description: description.trim() || null,
      maxPlayers: mp,
      sortOrder: Math.max(0, Math.round(sortOrder) || 0),
      active,
    };
    start(async () => {
      let id = game?.id ?? createdId;
      if (id) {
        // Don't resend an unchanged (possibly large) cover.
        const coverPatch = cover !== (game?.coverImage ?? "") || !game ? { coverImage: cover || null } : {};
        const r = await updateGame(id, { ...input, ...coverPatch });
        if (!r.ok) return setError(r.error);
      } else {
        const r = await createGame({ ...input, coverImage: cover || null });
        if (!r.ok) return setError(r.error);
        id = r.id;
        setCreatedId(r.id);
      }
      const l = await setGameDevices(id, Array.from(selected));
      if (!l.ok) return setError(l.error);
      onSaved();
    });
  }

  const isData = cover.startsWith("data:");

  return (
    <Modal open onClose={onClose} title={game ? "ویرایش بازی" : "بازی جدید"} size="lg">
      <div className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="label">نام بازی</label>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} />
          </div>
          <div>
            <label className="label">ژانر (اختیاری)</label>
            <input
              className="input"
              value={genre}
              onChange={(e) => setGenre(e.target.value)}
              placeholder="ورزشی، مبارزه‌ای، …"
              maxLength={40}
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">حداکثر بازیکن</label>
            <input
              type="number"
              className="input"
              min={1}
              max={12}
              value={maxPlayers}
              onChange={(e) => setMaxPlayers(e.target.value)}
              placeholder="بدون محدودیت"
            />
          </div>
          <div>
            <label className="label">ترتیب نمایش</label>
            <input
              type="number"
              className="input"
              min={0}
              value={sortOrder}
              onChange={(e) => setSortOrder(+e.target.value || 0)}
            />
          </div>
        </div>
        <div>
          <label className="label">توضیحات (اختیاری)</label>
          <textarea
            className="textarea"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={1000}
          />
        </div>

        {/* Cover */}
        <div>
          <label className="label">تصویر کاور</label>
          <div className="flex gap-3 items-start">
            <Cover src={cover || null} title={title} className="h-28 w-20 rounded-xl shrink-0" />
            <div className="flex-1 min-w-0 space-y-2">
              {isData ? (
                <div className="text-xs text-fg-muted bg-bg-subtle rounded-xl px-3 py-2.5">
                  تصویر آپلودشده (حدود {toPersianDigits(Math.round((cover.length * 3) / 4 / 1024))} کیلوبایت)
                </div>
              ) : (
                <input
                  className="input dir-ltr text-left"
                  value={cover}
                  onChange={(e) => setCover(e.target.value.trim())}
                  placeholder="https://…"
                />
              )}
              <div className="flex flex-wrap gap-2">
                <label className={cn("btn-secondary text-xs cursor-pointer", coverBusy && "opacity-50")}>
                  {coverBusy ? "در حال پردازش…" : "آپلود تصویر"}
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={onFile} disabled={coverBusy} />
                </label>
                {cover && (
                  <button type="button" onClick={() => setCover("")} className="btn-ghost text-danger text-xs">
                    حذف تصویر
                  </button>
                )}
              </div>
              <p className="text-xs text-fg-subtle">آدرس https یا آپلود؛ تصویر آپلودی به حداکثر ۴۸۰ پیکسل کوچک می‌شود.</p>
            </div>
          </div>
        </div>

        {/* Devices */}
        <div>
          <label className="label">نصب‌شده روی دستگاه‌ها</label>
          {groups.length === 0 ? (
            <div className="text-sm text-fg-muted">دستگاهی تعریف نشده است.</div>
          ) : (
            <div className="space-y-3 max-h-64 overflow-y-auto border border-border rounded-xl p-3">
              {groups.map((g) => {
                const ids = g.devices.map((d) => d.id);
                const all = ids.every((id) => selected.has(id));
                return (
                  <div key={g.key}>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs font-semibold text-fg-muted">{g.title}</span>
                      <button type="button" onClick={() => toggle(ids, !all)} className="text-xs text-brand hover:underline">
                        {all ? "هیچ‌کدام" : "همه"}
                      </button>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                      {g.devices.map((d) => (
                        <label
                          key={d.id}
                          className={cn(
                            "flex items-center gap-2 rounded-lg border px-2 py-1.5 text-sm cursor-pointer",
                            selected.has(d.id) ? "border-brand bg-brand/10" : "border-border",
                          )}
                        >
                          <input
                            type="checkbox"
                            checked={selected.has(d.id)}
                            onChange={(e) => toggle([d.id], e.target.checked)}
                            className="h-4 w-4 shrink-0"
                          />
                          <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: d.color }} />
                          <span className="truncate">
                            {d.name}
                            {!d.active && <span className="text-fg-subtle"> (غیرفعال)</span>}
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-4 w-4" />
          <span className="text-sm">فعال (نمایش در رزرو آنلاین)</span>
        </label>
        <ErrorLine error={error} />
        <FormButtons onClose={onClose} pending={pending || coverBusy} disabled={!title.trim()} onSubmit={submit} />
      </div>
    </Modal>
  );
}
