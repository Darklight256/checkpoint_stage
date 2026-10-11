"use client";

import { useTransition } from "react";
import { pauseSession, resumeSession } from "@/actions/sessions";
import { useRouter } from "next/navigation";

export function PauseResumeButton({
  id,
  status,
  className,
}: {
  id: string;
  status: string;
  className?: string;
}) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const isPaused = status === "paused";

  function toggle() {
    start(async () => {
      try {
        if (isPaused) await resumeSession(id);
        else await pauseSession(id);
        router.refresh();
      } catch (e) {
        alert(e instanceof Error ? e.message : "خطا");
      }
    });
  }

  return (
    <button
      onClick={toggle}
      disabled={pending}
      className={className ?? (isPaused ? "btn-success" : "btn-secondary")}
    >
      {isPaused ? "ادامه بازی" : "توقف موقت"}
    </button>
  );
}
