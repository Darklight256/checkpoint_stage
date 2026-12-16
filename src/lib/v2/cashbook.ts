import type { Workbook, Worksheet } from "exceljs";
import { ValueType } from "exceljs";
import { check, day, digits, digest, json, local, type DB } from "./core";

const months =
  "فروردین اردیبهشت خرداد تیر مرداد شهریور مهر آبان آذر دی بهمن اسفند".split(
    " ",
  );
const oldColumns = [
  "ردیف",
  "تاریخ",
  "شرح",
  "محل",
  "بستانکار",
  "بدهکار",
  "مانده",
];
const amounts = [
  "مبلغ پرداختی (ریال)",
  "مبلغ پرداختی (تومان)",
  "مبلغ واریزی (ریال)",
  "مبلغ واریزی (تومان)",
  "مانده/تراز بعد (تومان)",
];
const isBlank = (v: string) => !v || v === "-";
function cells(ws: Worksheet, line: number) {
  const row = ws.getRow(line);
  return Array.from({ length: ws.columnCount }, (_, i) => {
    const c = row.getCell(i + 1);
    const v = c.type === ValueType.Formula ? c.result : c.value;
    if (c.type === ValueType.Formula && v == null) return "#بدون‌نتیجه";
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    if (v && typeof v === "object") return "#نامعتبر";
    return String(v ?? "").trim();
  });
}
// Work in whole rials for the archive only. Never round a bill into the toman journal.
function rial(s: string, scale = 1) {
  if (isBlank(s)) return 0;
  const text = digits(s)
    .replace(/[,٬\s]/g, "")
    .replace("٫", ".")
    .replace(/^\((.*)\)$/, "-$1");
  check(/^-?\d+(\.\d+)?$/.test(text), "رقم یا نتیجهٔ فرمول معتبر نیست");
  const value = Number(text) * scale;
  const exact = Math.round(value);
  check(
    Number.isSafeInteger(exact) && Math.abs(value - exact) < 0.00001,
    "مبلغ خارج از محدوده یا کسری از ریال است",
  );
  return exact;
}
function checked(n: number) {
  check(Number.isSafeInteger(n), "جمع مبالغ از محدوده خارج است");
  return n;
}
function dateKey(raw: string) {
  const key = digits(raw).replace(/\s/g, "");
  if (!/^14\d{2}[-/]\d{1,2}[-/]\d{1,2}$/.test(key)) return "";
  try {
    return day(key).toISODate() || "";
  } catch {
    return "";
  }
}
function monthKey(title: string) {
  const parts = digits(title).split(/\s+/);
  const month = months.indexOf(parts[0]) + 1;
  check(
    month && parts.length === 2 && /^14\d\d$/.test(parts[1]),
    "عنوان ماه شناسایی نشد",
  );
  return parts[1] + "-" + String(month).padStart(2, "0");
}
function readSheet(ws: Worksheet, prior: number | null) {
  const old = ws.name === "قدیم",
    header = cells(ws, 1);
  const monthly = [
    "تاریخ",
    "عنوان",
    "شرح",
    "نوع",
    ...(header[4] === "از محل" ? ["از محل"] : []),
    ...amounts,
    "تصویر رسید",
  ];
  const expected = old ? oldColumns : monthly;
  check(
    expected.every((h, i) => h === header[i]),
    "سرستون دفتر مالی تغییر کرده است",
  );
  const key = old ? "" : monthKey(ws.name);
  const base = old ? 4 : header.indexOf(amounts[0]);
  const rows = [],
    controls: {
      line: number;
      raw: string[];
      out: number;
      incoming: number;
      recorded: number;
    }[] = [];
  let opening = 0,
    paid = 0,
    received = 0,
    running = 0,
    seenOpening = false,
    seenTotal = false,
    skipped = 0;
  for (let line = 2; line <= ws.rowCount; line++) {
    const raw = cells(ws, line);
    if (raw.every((x) => !x)) continue;
    check(
      raw.slice(expected.length).every((x) => !x),
      "ستون ناشناخته در دفتر مالی",
    );
    const out = old ? rial(raw[5]) : rial(raw[base]);
    const incoming = old ? rial(raw[4]) : rial(raw[base + 2]);
    const balance = raw[old ? 6 : base + 4];
    const recorded = isBlank(balance) ? null : rial(balance, old ? 1 : 10);
    const title = raw[old ? 2 : 1],
      date = raw[old ? 1 : 0],
      description = old ? "" : raw[2],
      source = old ? raw[3] : base === 5 ? raw[4] : "";
    if (!old)
      check(
        rial(raw[base + 1], 10) === out && rial(raw[base + 3], 10) === incoming,
        "ستون‌های ریال و تومان همخوان نیستند",
      );
    if (
      !out &&
      !incoming &&
      !title &&
      !date &&
      !description &&
      isBlank(source)
    ) {
      check(
        recorded == null || recorded === running,
        "ماندهٔ ردیف خالی تغییر کرده است",
      );
      skipped++;
      continue;
    }
    if (!old && date === "مجموع") {
      check(
        !seenTotal &&
          seenOpening &&
          recorded === running &&
          out === paid + controls[0].out &&
          incoming === received + controls[0].incoming,
        "جمع ماه با جزئیات مغایرت دارد",
      );
      controls.push({ line, raw, out, incoming, recorded });
      seenTotal = true;
      continue;
    }
    check(!seenTotal, "پس از جمع ماه ردیف دیگری پیدا شد");
    if (!old && title === "بدهی ماه قبل") {
      check(
        !seenOpening &&
          !rows.length &&
          prior !== null &&
          incoming - out === prior &&
          recorded === prior,
        "مانده انتقالی با پایان برگه قبلی منطبق نیست",
      );
      running = opening = prior;
      seenOpening = true;
      controls.push({ line, raw, out, incoming, recorded });
      continue;
    }
    check(old || seenOpening, "مانده ابتدای دوره در دسترس نیست");
    check(
      (out > 0 && incoming === 0) || (incoming > 0 && out === 0),
      "جهت گردش مشخص نیست",
    );
    paid = checked(paid + out);
    received = checked(received + incoming);
    running = checked(running + incoming - out);
    check(recorded === running, "مانده با ردیف‌های قبل منطبق نیست");
    const iso = dateKey(date),
      issues: string[] = [];
    if (!iso) issues.push(date ? "تاریخ ناقص یا نامعتبر" : "بدون تاریخ");
    else if (
      key &&
      !digits(date)
        .replaceAll("/", "-")
        .startsWith(key + "-")
    )
      issues.push("تاریخ خارج از ماه");
    if ((out || incoming) % 10 !== 0) issues.push("کسری از تومان");
    if (!old && raw[3] !== (out ? "پرداخت" : "واریز"))
      issues.push("نوع نامنطبق");
    rows.push({
      line,
      date,
      iso,
      title,
      description,
      source,
      out,
      incoming,
      recorded,
      raw,
      issues,
    });
  }
  check(
    old ? rows.length > 0 : seenOpening && seenTotal,
    "کنترل پایان ماه موجود نیست",
  );
  for (const row of rows)
    if (
      rows.some(
        (other) =>
          other !== row &&
          other.out === row.out &&
          other.incoming === row.incoming &&
          other.title === row.title &&
          other.date === row.date,
      )
    )
      row.issues.push("عنوان، تاریخ و مبلغ مشابه");
  const summary = {
    title: ws.name,
    key,
    count: rows.length,
    opening,
    paid,
    received,
    closing: running,
    skipped,
    controls: controls.length,
    incomplete: rows.filter((r) => !r.iso).length,
    fractional: rows.filter((r) => (r.out || r.incoming) % 10).length,
    similar: rows.filter((r) => r.issues.includes("عنوان، تاریخ و مبلغ مشابه"))
      .length,
  };
  return { header, summary, rows, controls };
}
export function parseCashbook(wb: Workbook) {
  const sheets = [],
    empty: string[] = [];
  let previous: number | null = null;
  for (const ws of wb.worksheets) {
    check(
      ws.rowCount <= 3000 && ws.columnCount <= 40,
      "برگهٔ مالی بیش از حد بزرگ است",
    );
    if (!ws.actualRowCount) {
      empty.push(ws.name);
      continue;
    }
    check(
      sheets.length ? ws.name !== "قدیم" : ws.name === "قدیم",
      "ابتدا دفتر قدیمی لازم است",
    );
    const sheet = readSheet(ws, previous);
    if (sheets.length > 1)
      check(
        sheet.summary.key > sheets.at(-1)!.summary.key,
        "ترتیب ماه‌ها معتبر نیست",
      );
    previous = sheet.summary.closing;
    sheets.push(sheet);
  }
  check(sheets.length > 1, "ماه بعد برای تأیید واحد دفتر قدیمی لازم است");
  const monthly = sheets.map((s) => s.summary);
  const sum = (
    field:
      "count" | "paid" | "received" | "incomplete" | "fractional" | "controls",
  ) => checked(monthly.reduce((n, x) => n + x[field], 0));
  const summary = {
    cashbook: true,
    monthly,
    count: sum("count"),
    paid: sum("paid"),
    received: sum("received"),
    closing: previous,
    incomplete: sum("incomplete"),
    fractional: sum("fractional"),
    controls: sum("controls"),
    empty,
  };
  check(
    summary.received - summary.paid === summary.closing,
    "تراز کل همخوان نیست",
  );
  const payload = { summary, sheets };
  return { hash: digest(json(payload)), payload };
}

export async function reviewCashbook(
  db: DB,
  snapshot: ReturnType<typeof parseCashbook>["payload"],
) {
  // Find candidates only. Payment date and amount cannot prove identity.
  const expenses = await db.expense.findMany({
    select: { paidAt: true, amount: true },
  });
  const candidates = new Set(
    expenses.map((e) => local(e.paidAt).toISODate() + "|" + e.amount * 10),
  );
  for (const s of snapshot.sheets)
    for (const r of s.rows)
      if (r.out && r.iso && candidates.has(r.iso + "|" + r.out))
        r.issues.push("تاریخ و مبلغ مشابه در نرم‌افزار");
  return snapshot;
}
