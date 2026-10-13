"use client";

import { useState } from "react";
import { EndSessionModal } from "./EndSessionModal";
import type { EndPricingContext } from "@/lib/session-pricing";

interface Props {
  sessionId: string;
  ctx: EndPricingContext;
  menuTotal: number;
  reservation?: { code: string | null; depositAmount: number; depositStatus: string; depositIsTest: boolean } | null;
  redirectKind?: "invoice" | "session";
  redirectBase?: string;
  label?: string;
  className?: string;
}

export function EndSessionButton({
  sessionId,
  ctx,
  menuTotal,
  reservation,
  redirectKind,
  redirectBase,
  label = "پایان سشن",
  className = "btn-success",
}: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)} className={className}>
        {label}
      </button>
      {open && (
        <EndSessionModal
          sessionId={sessionId}
          ctx={ctx}
          menuTotal={menuTotal}
          reservation={reservation}
          redirectKind={redirectKind}
          redirectBase={redirectBase}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
