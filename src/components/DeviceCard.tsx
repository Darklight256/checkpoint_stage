"use client";

import { cn } from "@/lib/cn";
import { LiveTimer } from "./LiveTimer";
import { formatToman } from "@/lib/format";
import Link from "next/link";
import { useState } from "react";
import { StartSessionModal } from "./StartSessionModal";
import type { Customer } from "@prisma/client";

interface DeviceCardProps {
  device: {
    id: string;
    name: string;
    label: string;
    category: string;
    status: string;
    color: string;
    active: boolean;
  };
  session: {
    id: string;
    startedAt: Date;
    numberOfPlayers: number;
    pausedMinutes: number;
    status: string;
    pausedAt?: Date | null;
    estimatedCost: number;
    playerNames: string[];
  } | null;
  tariffs: { id: string; name: string; isDefault: boolean; hourlyRate: number }[];
  recentCustomers: Pick<Customer, "id" | "fullName" | "phone">[];
  // Confirmed reservation starting within the next 3 hours (chip only).
  upcomingReservation?: { time: string; name: string } | null;
}

const STATUS_LABELS: Record<string, string> = {
  free: "آزاد",
  in_use: "در حال استفاده",
  reserved: "رزرو شده",
  out_of_service: "خارج از سرویس",
  paused: "متوقف",
};

export function DeviceCard({ device, session, tariffs, recentCustomers, upcomingReservation }: DeviceCardProps) {
  const [startOpen, setStartOpen] = useState(false);
  const isActive = session && (session.status === "active" || session.status === "paused");
  const isPaused = session?.status === "paused";

  const status = isPaused ? "paused" : device.status;

  return (
    <>
      <div
        className={cn(
          "card p-4 sm:p-5 relative overflow-hidden flex flex-col gap-3",
          "transition-all hover:shadow-lg",
          status === "in_use" && "ring-2 ring-info/40",
          status === "paused" && "ring-2 ring-warning/40",
          !device.active && "opacity-60",
        )}
      >
        {/* Color stripe */}
        <div
          className="absolute top-0 right-0 left-0 h-1"
          style={{ background: device.color }}
        />

        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="h-11 w-11 rounded-xl flex items-center justify-center font-bold text-white shrink-0"
              style={{ background: device.color }}
            >
              {device.label}
            </div>
            <div className="min-w-0">
              <div className="font-semibold truncate">{device.name}</div>
              <div className="text-xs text-fg-muted">
                {device.category === "vip" ? "🌟 VIP" : "عادی"}
              </div>
            </div>
          </div>
          <span
            className={cn(
              "badge border",
              `status-${status}`,
            )}
          >
            <span
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                status === "in_use" ? "bg-info animate-pulse_dot" : "",
                status === "paused" ? "bg-warning" : "",
                status === "free" ? "bg-success" : "",
                status === "reserved" ? "bg-warning" : "",
                status === "out_of_service" ? "bg-fg-subtle" : "",
              )}
            />
            {STATUS_LABELS[status] ?? status}
          </span>
        </div>

        {upcomingReservation && (
          <div className="badge-warning self-start max-w-full">
            <span className="truncate min-w-0">رزرو {upcomingReservation.time} — {upcomingReservation.name}</span>
          </div>
        )}

        {isActive && session ? (
          <div className="flex flex-col gap-3 pt-1">
            <div className="grid grid-cols-2 gap-2">
              <div className="bg-bg-subtle rounded-xl px-3 py-2">
                <div className="text-xs text-fg-muted mb-0.5">زمان</div>
                <LiveTimer
                  startedAt={session.startedAt}
                  pausedMs={session.pausedMinutes * 60 * 1000}
                  isPaused={isPaused}
                  pausedAt={session.pausedAt}
                  className="font-bold text-lg"
                />
              </div>
              <div className="bg-bg-subtle rounded-xl px-3 py-2">
                <div className="text-xs text-fg-muted mb-0.5">هزینه تقریبی</div>
                <div className="font-bold text-lg text-brand">
                  {formatToman(session.estimatedCost, { unit: false })}
                </div>
              </div>
            </div>

            {session.playerNames.length > 0 && (
              <div className="text-xs text-fg-muted truncate">
                👥 {session.playerNames.join("، ")}
                {session.numberOfPlayers > session.playerNames.length && (
                  <span> + {session.numberOfPlayers - session.playerNames.length} نفر</span>
                )}
              </div>
            )}

            <Link
              href={`/sessions/${session.id}`}
              className="btn-primary w-full"
            >
              مدیریت سشن
            </Link>
          </div>
        ) : device.status === "free" ? (
          <button
            onClick={() => setStartOpen(true)}
            disabled={!device.active}
            className="btn-primary w-full mt-1"
          >
            شروع سشن
          </button>
        ) : (
          <div className="text-sm text-fg-muted text-center py-3">
            {STATUS_LABELS[device.status] ?? device.status}
          </div>
        )}
      </div>

      {startOpen && (
        <StartSessionModal
          device={device}
          tariffs={tariffs}
          recentCustomers={recentCustomers}
          onClose={() => setStartOpen(false)}
        />
      )}
    </>
  );
}
