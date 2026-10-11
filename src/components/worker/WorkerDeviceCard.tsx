"use client";

import { cn } from "@/lib/cn";
import { LiveTimer } from "../LiveTimer";
import { formatToman } from "@/lib/format";
import Link from "next/link";
import { useState } from "react";
import { StartSessionModal } from "../StartSessionModal";

type Customer = { id: string; fullName: string; phone: string | null };

interface Props {
  device: { id: string; name: string; label: string; category: string; status: string; color: string; active: boolean };
  session: {
    id: string;
    startedAt: Date;
    numberOfPlayers: number;
    pausedMinutes: number;
    status: string;
    pausedAt: Date | null;
    estimatedCost: number;
    playerNames: string[];
  } | null;
  tariffs: { id: string; name: string; isDefault: boolean; hourlyRate: number }[];
  recentCustomers: Customer[];
  // Confirmed reservation starting within the next 3 hours (chip only).
  upcomingReservation?: { time: string; name: string } | null;
}

const STATUS: Record<string, string> = {
  free: "آزاد",
  in_use: "در حال بازی",
  reserved: "رزرو",
  out_of_service: "خارج از سرویس",
  paused: "متوقف",
};

export function WorkerDeviceCard({ device, session, tariffs, recentCustomers, upcomingReservation }: Props) {
  const [startOpen, setStartOpen] = useState(false);
  const isActive = session && (session.status === "active" || session.status === "paused");
  const isPaused = session?.status === "paused";
  const status = isPaused ? "paused" : device.status;

  return (
    <>
      <div
        className={cn(
          "card p-4 relative overflow-hidden",
          status === "in_use" && "ring-2 ring-info/40",
          status === "paused" && "ring-2 ring-warning/40",
          !device.active && "opacity-60",
        )}
      >
        <div className="absolute top-0 inset-x-0 h-1" style={{ background: device.color }} />

        <div className="flex items-center gap-3">
          <div
            className="h-12 w-12 rounded-xl flex items-center justify-center font-bold text-white shrink-0 text-sm"
            style={{ background: device.color }}
          >
            {device.label}
          </div>
          <div className="flex-1 min-w-0">
            <div className="font-semibold truncate">{device.name}</div>
            <span className={cn("badge border text-xs", `status-${status}`)}>
              {STATUS[status] ?? status}
            </span>
          </div>
        </div>

        {upcomingReservation && (
          <div className="badge-warning mt-3 max-w-full">
            <span className="truncate min-w-0">رزرو {upcomingReservation.time} — {upcomingReservation.name}</span>
          </div>
        )}

        {isActive && session ? (
          <div className="mt-3 space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div className="bg-bg-subtle rounded-xl px-3 py-2 text-center">
                <div className="text-[11px] text-fg-muted mb-0.5">زمان</div>
                <LiveTimer
                  startedAt={session.startedAt}
                  pausedMs={session.pausedMinutes * 60000}
                  isPaused={isPaused}
                  pausedAt={session.pausedAt}
                  className="font-bold text-lg"
                />
              </div>
              <div className="bg-bg-subtle rounded-xl px-3 py-2 text-center">
                <div className="text-[11px] text-fg-muted mb-0.5">مبلغ</div>
                <div className="font-bold text-lg text-brand">
                  {formatToman(session.estimatedCost, { unit: false })}
                </div>
              </div>
            </div>
            {session.playerNames.length > 0 && (
              <div className="text-xs text-fg-muted truncate">👥 {session.playerNames.join("، ")}</div>
            )}
            <Link href={`/worker/sessions/${session.id}`} className="btn-primary w-full h-12">
              مدیریت و دریافت وجه
            </Link>
          </div>
        ) : device.status === "free" ? (
          <button onClick={() => setStartOpen(true)} disabled={!device.active} className="btn-success w-full h-12 mt-3 text-base">
            شروع بازی
          </button>
        ) : (
          <div className="text-sm text-fg-muted text-center py-3 mt-2">{STATUS[device.status] ?? device.status}</div>
        )}
      </div>

      {startOpen && (
        <StartSessionModal
          device={device}
          tariffs={tariffs}
          recentCustomers={recentCustomers}
          sessionBasePath="/worker/sessions"
          onClose={() => setStartOpen(false)}
        />
      )}
    </>
  );
}
