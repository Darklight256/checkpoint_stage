"use client";

import { useTransition } from "react";
import { cancelSession } from "@/actions/sessions";
import { useRouter } from "next/navigation";

export function CancelSessionButton({
  id,
  backHref = "/panel",
  className = "btn-danger",
}: {
  id: string;
  backHref?: string;
  className?: string;
}) {
  const [pending, start] = useTransition();
  const router = useRouter();

  function handle() {
    if (!confirm("سشن لغو شود؟ هیچ فاکتوری صادر نخواهد شد.")) return;
    start(async () => {
      await cancelSession(id);
      router.push(backHref);
      router.refresh();
    });
  }

  return (
    <button onClick={handle} disabled={pending} className={className}>
      لغو سشن
    </button>
  );
}
