"use client";

import { useState } from "react";

export function CopyLinkBox({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-2">
      <div className="font-mono text-xs break-all bg-bg-subtle rounded-lg p-3 dir-ltr text-left">
        {link}
      </div>
      <div className="flex gap-2">
        <a href={link} target="_blank" rel="noopener" className="btn-primary flex-1">
          رفتن به درگاه پرداخت
        </a>
        <button
          type="button"
          onClick={() => {
            navigator.clipboard.writeText(link);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          className="btn-secondary"
        >
          {copied ? "✓ کپی شد" : "کپی لینک"}
        </button>
      </div>
    </div>
  );
}
