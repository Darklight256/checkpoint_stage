import Link from "next/link";
import { toPersianDigits } from "@/lib/format";

interface Props {
  basePath: string;
  page: number;
  pages: number;
  // Extra query params to preserve (e.g. { q: "ali" })
  query?: Record<string, string | undefined>;
}

function href(basePath: string, page: number, query?: Record<string, string | undefined>) {
  const params = new URLSearchParams();
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v) params.set(k, v);
    }
  }
  params.set("page", String(page));
  return `${basePath}?${params.toString()}`;
}

export function Pagination({ basePath, page, pages, query }: Props) {
  if (pages <= 1) return null;

  // Window of page numbers around current
  const nums: number[] = [];
  const start = Math.max(1, page - 2);
  const end = Math.min(pages, start + 4);
  for (let i = start; i <= end; i++) nums.push(i);

  return (
    <div className="flex items-center justify-center gap-1.5 flex-wrap pt-2">
      <Link
        href={href(basePath, Math.max(1, page - 1), query)}
        aria-disabled={page <= 1}
        className={`btn-secondary h-10 px-3 ${page <= 1 ? "pointer-events-none opacity-40" : ""}`}
      >
        قبلی
      </Link>
      {nums.map((n) => (
        <Link
          key={n}
          href={href(basePath, n, query)}
          className={`btn h-10 w-10 p-0 ${n === page ? "bg-brand text-white" : "btn-secondary"}`}
        >
          {toPersianDigits(n)}
        </Link>
      ))}
      <Link
        href={href(basePath, Math.min(pages, page + 1), query)}
        aria-disabled={page >= pages}
        className={`btn-secondary h-10 px-3 ${page >= pages ? "pointer-events-none opacity-40" : ""}`}
      >
        بعدی
      </Link>
    </div>
  );
}
