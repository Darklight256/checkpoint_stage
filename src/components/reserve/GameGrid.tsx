"use client";

import { useState } from "react";
import Link from "next/link";

export interface GameCard {
  id: string;
  title: string;
  genre: string | null;
  coverImage: string | null;
  meta: string; // "تا ۲ نفر، ۳ سیستم" (server-formatted)
  href: string;
}

// Wizard step 2: game tiles with a client-side title/genre filter.
export function GameGrid({ games, color }: { games: GameCard[]; color: string }) {
  const [q, setQ] = useState("");
  const term = q.trim().toLowerCase();
  const shown = term
    ? games.filter((g) => g.title.toLowerCase().includes(term) || (g.genre ?? "").toLowerCase().includes(term))
    : games;

  return (
    <div className="space-y-4">
      {games.length > 4 && (
        <input
          type="search"
          className="input"
          placeholder="جستجوی بازی..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="جستجوی بازی"
        />
      )}
      {shown.length === 0 ? (
        <div className="card p-8 text-center text-sm text-fg-muted">بازی‌ای با این نام پیدا نشد</div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {shown.map((g) => (
            <Link
              key={g.id}
              href={g.href}
              className="card overflow-hidden hover:border-brand hover:shadow-lg transition-all animate-fade_in"
            >
              {g.coverImage ? (
                <img src={g.coverImage} alt="" loading="lazy" className="w-full aspect-[4/3] object-cover bg-bg-subtle" />
              ) : (
                <div
                  className="w-full aspect-[4/3] flex items-center justify-center text-4xl font-extrabold text-white"
                  style={{ background: color }}
                  aria-hidden
                >
                  {Array.from(g.title.trim())[0] ?? "?"}
                </div>
              )}
              <div className="p-3">
                <div className="font-semibold text-sm line-clamp-2">{g.title}</div>
                {g.genre && <div className="text-xs text-fg-muted mt-0.5 truncate">{g.genre}</div>}
                <div className="text-[11px] text-fg-subtle mt-1">{g.meta}</div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
