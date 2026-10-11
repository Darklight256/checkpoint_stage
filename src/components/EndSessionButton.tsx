"use client";

import { useState } from "react";
import { EndSessionModal } from "./EndSessionModal";
import type { EndPricingContext } from "@/lib/session-pricing";

interface Props {
  sessionId: string;
  ctx: EndPricingContext;
  menuTotal: number;
  redirectKind?: "invoice" | "session";
  redirectBase?: string;
  label?: string;
  className?: string;
}

export function EndSessionButton({
  sessionId,
  ctx,
  menuTotal,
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
          redirectKind={redirectKind}
          redirectBase={redirectBase}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
