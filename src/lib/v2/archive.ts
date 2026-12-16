import { ValueType, type Worksheet } from "exceljs";
import { parseCashbook, reviewCashbook } from "./cashbook";
import { readWorkbook } from "./import";
import {
  DB,
  Actor,
  add,
  check,
  data,
  day,
  digest,
  digits,
  get,
  json,
  role,
} from "./core";

// Keep source records separate from invoices, approved accounts and active stations.
// A new snapshot is reviewed independently, never summed with a previous export.
const tabs = [
  "لیست مشتریان",
  "لیست مشتریان ۲",
  "اطلاعات کنسول‌ها",
  "تخفیف‌ها",
  "پیشنهادات",
  "حساب",
];
function contents(ws: Worksheet, n: number) {
  const row = ws.getRow(n);
  return Array.from({ length: ws.columnCount }, (_, i) => {
    const c = row.getCell(i + 1);
    const v = c.type === ValueType.Formula ? c.result : c.value;
    if (v instanceof Date) return v.toISOString().slice(11, 19);
    if (v && typeof v === "object") return "#نامعتبر";
    return String(v ?? "");
  });
}
function amount(s: string, unit: string) {
  const t = digits(s).replace(/[,٬]/g, "");
  if (!/^\d+$/.test(t)) return null;
  const v = Number(t) / (unit === "ریال" ? 10 : 1);
  return Number.isSafeInteger(v) && v <= 9e14 ? v : null;
}
function phoneKey(raw: string) {
  const v = digits(raw)
    .replace(/[\s()-]/g, "")
    .replace(/^(\+98|0098|98)(?=9\d{9}$)/, "0")
    .replace(/^9(\d{9})$/, "09$1");
  return /^09\d{9}$/.test(v) ? v : "";
}
function dateKey(raw: string) {
  const value = digits(raw).replace(/\s/g, "");
  if (!/^14\d{2}[-/]\d{1,2}[-/]\d{1,2}$/.test(value)) return "";
  try {
    return day(value).toISODate() || "";
  } catch {
    return "";
  }
}
function parseVisits(ws: Worksheet, old: boolean) {
  const dateCol = old ? 16 : 11,
    paidCol = old ? 14 : 10,
    dueCol = old ? 9 : 8,
    studentCol = old ? 12 : 9;
  const unit = old ? "ریال" : "تومان";
  const header = contents(ws, 1).map((x) => x.trim());
  for (const [k, h] of [
    [1, "نام"],
    [2, "شماره همراه"],
    [3, "کنسول شماره"],
    [4, "ساعت شروع"],
    [5, "ساعت پایان"],
    [6, "تعداد دسته"],
    [studentCol, "شماره دانشجویی"],
    [dueCol, "قابل پرداخت"],
    [paidCol, "پرداخت شده"],
    [dateCol, "تاریخ"],
  ] as const)
    check(header[k] === h, "ساختار برگه مشتریان تغییر کرده است");
  const rows = [],
    unassigned = [];
  let latest = "";
  for (let line = 2; line <= ws.rowCount; line++) {
    const raw = contents(ws, line);
    if (
      ![1, 2, 3, 4, 5, 6, studentCol, paidCol, dateCol].some((i) =>
        raw[i]?.trim(),
      )
    ) {
      if (raw.slice(7).some((x) => x && !x.startsWith("#") && x !== "0"))
        unassigned.push({ line, raw });
      continue;
    }
    const date = dateKey(raw[dateCol]),
      paid = amount(raw[paidCol], unit),
      due = amount(raw[dueCol], unit),
      phone = phoneKey(raw[2]);
    const issues: string[] = [];
    if (!date) issues.push(raw[dateCol] ? "تاریخ نامعتبر" : "بدون تاریخ");
    else if (date < latest) issues.push("تاریخ عقب‌تر از سوابق قبلی");
    if (date > latest) latest = date;
    if (!raw[3]) issues.push("کنسول نامشخص");
    if (!raw[4] || !raw[5] || !(Number(raw[7]) > 0))
      issues.push("زمان نامعتبر");
    if (raw[2] && !phone) issues.push("شماره نامعتبر");
    if (paid == null)
      issues.push(raw[paidCol] ? "مبلغ نامعتبر" : "پرداخت نامشخص");
    else if (!paid) issues.push("پرداخت صفر");
    if (due == null) issues.push("مبلغ قابل پرداخت نامعتبر");
    else if (paid != null && paid !== due)
      issues.push(
        due > 0 && paid === 10 * due ? "پرداخت ده‌برابر" : "اختلاف مبلغ",
      );
    rows.push({ line, raw, date, paid, due, phone, issues });
  }
  // Same station and interval may be a split between players. Preserve both sides.
  const groups = new Map<string, number[]>();
  for (const r of rows) {
    if (!r.raw[3] || !r.raw[4] || !r.raw[5]) continue;
    const key = json([r.date || "undated", ...r.raw.slice(3, 6)]);
    const group = groups.get(key) || [];
    group.push(r.line);
    groups.set(key, group);
  }
  for (const r of rows) {
    const group =
      groups.get(json([r.date || "undated", ...r.raw.slice(3, 6)])) || [];
    if (
      group.some((n) => n !== r.line && (r.date || Math.abs(n - r.line) === 1))
    )
      r.issues.push("زمان و کنسول مشابه");
  }
  const total = rows.reduce((n, r) => n + (r.paid ?? 0), 0);
  check(Number.isSafeInteger(total), "جمع مبالغ خارج از محدوده است");
  return {
    title: ws.name,
    unit,
    header,
    rows,
    unassigned,
    summary: {
      count: rows.length,
      total,
      unassigned: unassigned.length,
      explicitDates: rows.filter((r) => r.date).length,
      missing: rows.filter((r) => r.paid === null).length,
      zeros: rows.filter((r) => r.paid === 0).length,
      flagged: rows.filter((r) => r.issues.length).length,
      tenfold: rows
        .filter((r) => r.issues.includes("پرداخت ده‌برابر"))
        .map((r) => r.line),
      similar: rows.filter((r) => r.issues.includes("زمان و کنسول مشابه"))
        .length,
    },
  };
}

export async function parseArchive(file: Buffer) {
  const wb = await readWorkbook(file);
  if (wb.getWorksheet("قدیم")) return parseCashbook(wb);
  return parseGames(wb);
}
function parseGames(wb: Awaited<ReturnType<typeof readWorkbook>>) {
  const sheets = tabs.map((t) => {
    const s = wb.getWorksheet(t);
    check(
      s && s.rowCount <= 3000 && s.columnCount <= 40,
      "ساختار شش برگه شناسایی نشد",
    );
    return s;
  });
  const visits = [parseVisits(sheets[0], true), parseVisits(sheets[1], false)];
  const other = sheets.slice(2).map((ws) => {
    const rows = [];
    for (let line = 2; line <= ws.rowCount; line++) {
      const cells = contents(ws, line);
      // The second section is an account placeholder, never ingest credentials.
      if (ws === sheets[2] && cells.some((v) => v.includes("اکانت اول"))) break;
      if (cells.some((v) => v.trim())) rows.push({ line, cells });
    }
    return { title: ws.name, header: contents(ws, 1), rows };
  });
  const consoles = other[0].rows.map((r) => ({
    name: r.cells[0],
    games: r.cells
      .slice(1)
      .map((x) => x.trim())
      .filter(Boolean),
  }));
  const phoneCount = new Set(
    visits.flatMap((v) => v.rows.map((r) => r.phone).filter(Boolean)),
  ).size;
  const control = amount(sheets[5].getCell("B2").text, "ریال");
  const summary = {
    sheets: visits.map((v) => ({ title: v.title, unit: v.unit, ...v.summary })),
    phoneCount,
    control,
    controlMatched: control !== null && visits[0].summary.total === control,
    consoles: consoles.length,
    installations: consoles.reduce((s, x) => s + x.games.length, 0),
    suggestions: other[2].rows.length,
    discounts: other[1].rows.length,
  };
  const payload = { visits, other, summary };
  return { hash: digest(json(payload)), payload };
}

type Snapshot = ReturnType<typeof parseGames>["payload"];
export async function stageArchive(
  db: DB,
  a: Actor,
  file: Buffer,
  confirmed?: string,
) {
  role(a, "manager");
  check(
    process.env.CHECKPOINT_SANDBOX === "1",
    "فقط در محیط آزمایشی مجاز است",
    403,
  );
  const { hash, payload } = await parseArchive(file);
  const id = "archive:" + hash;
  const replay = !!(await get(db, id));
  if (confirmed) {
    check(confirmed === hash, "فایل یا پیش‌نمایش تغییر کرده است", 409);
    if (!replay)
      await add(
        db,
        "sheets" in payload ? "legacyCashbook" : "legacyWorkbook",
        a.id,
        { ...payload, fileHash: digest(file) },
        id,
        undefined,
        undefined,
        "review",
      );
  }
  return { hash, replay, summary: payload.summary };
}
export async function archiveView(db: DB, a: Actor, id: unknown, cash = false) {
  role(a, "manager");
  const versions = await db.document.findMany({
    where: {
      kind: cash ? "legacyCashbook" : "legacyWorkbook",
      state: "review",
    },
    select: { id: true, at: true },
    orderBy: { at: "desc" },
  });
  const selected = versions.find((v) => v.id === id) ?? versions[0];
  if (!selected) return { versions };
  const content = data(await get(db, selected.id));
  if (cash) {
    const { summary, sheets } = await reviewCashbook(db, content);
    return { versions, selected, summary, sheets };
  }
  const snapshot = content as Snapshot;
  const numbers = new Set(
    (await db.customer.findMany({ select: { phone: true } }))
      .map((c) => phoneKey(c.phone || ""))
      .filter(Boolean),
  );
  const matched = snapshot.visits.flatMap((v) =>
    v.rows.filter((r) => r.phone && numbers.has(r.phone)),
  );
  return {
    versions,
    selected,
    summary: {
      ...snapshot.summary,
      matchedPhones: new Set(matched.map((x) => x.phone)).size,
      matchedRows: matched.length,
    },
    other: snapshot.other,
    visits: snapshot.visits.map((v) => ({
      ...v,
      rows: v.rows.map((r) => {
        const raw = [...r.raw];
        raw[2] = r.phone
          ? "•••• " + r.phone.slice(-4)
          : raw[2]
            ? "نامعتبر"
            : "";
        const student = v.unit === "ریال" ? 12 : 9;
        raw[student] = raw[student] ? "ثبت شده" : "";
        return {
          line: r.line,
          raw,
          paid: r.paid,
          due: r.due,
          issues:
            r.phone && numbers.has(r.phone)
              ? [...r.issues, "شماره مشابه در نرم‌افزار"]
              : r.issues,
          match: !!r.phone && numbers.has(r.phone),
        };
      }),
    })),
  };
}
