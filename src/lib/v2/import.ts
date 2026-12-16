import Excel from "exceljs";
import { parse } from "csv-parse/sync";
import {
  Actor,
  DB,
  Input,
  post,
  add,
  check,
  data,
  day,
  digest,
  digits,
  get,
  local,
  num,
  period,
  revise,
  role,
  str,
  Fault,
} from "./core";
import { book, categories } from "./finance";
const headers: Record<string, string> = {
  date: "تاریخ",
  amount: "مبلغ",
  account: "حساب",
  category: "دسته",
  description: "شرح",
  vendor: "فروشنده",
  reference: "مرجع",
  title: "دارایی",
  serial: "سریال",
  life: "عمر",
  residual: "اسقاط",
  state: "وضعیت",
};
export async function readWorkbook(file: Buffer) {
  check(
    file.length <= 2100000 && file.subarray(0, 2).toString() === "PK",
    "پرونده اکسل معتبر لازم است",
  );
  // Inspect uncompressed sizes before handing the zip to the worksheet parser.
  const end = file.lastIndexOf(Buffer.from("504b0506", "hex"));
  check(end > 0 && end + 22 <= file.length, "ساختار پرونده نامعتبر است");
  let pos = file.readUInt32LE(end + 16),
    size = 0;
  for (let i = 0; i < file.readUInt16LE(end + 10); i++) {
    check(pos + 46 <= end && file.readUInt32LE(pos) === 0x02014b50);
    size += file.readUInt32LE(pos + 24);
    check(size <= 16000000 && i < 300, "پرونده فشرده بزرگ است");
    const len = file.readUInt16LE(pos + 28);
    check(
      !/vbaProject|externalLinks|\.bin$/i.test(
        file.subarray(pos + 46, pos + 46 + len).toString(),
      ),
      "ماکرو یا پیوند خارجی مجاز نیست",
    );
    pos += 46 + len + file.readUInt16LE(pos + 30) + file.readUInt16LE(pos + 32);
  }
  const wb = new Excel.Workbook();
  await wb.xlsx.load(file as any);
  return wb;
}
async function rows(file: Buffer, sheet?: string) {
  if (file.subarray(0, 2).toString() === "PK") {
    const wb = await readWorkbook(file);
    const ws = sheet ? wb.getWorksheet(sheet) : wb.worksheets[0];
    check(
      ws && ws.rowCount <= 1001 && ws.columnCount <= 80,
      "برگه نامعتبر یا بیش از حد بزرگ",
    );
    const table: string[][] = [];
    for (let i = 1; i <= ws.rowCount; i++) {
      const row = ws.getRow(i);
      table.push(
        Array.from({ length: ws.columnCount }, (_, j) => {
          const cell = row.getCell(j + 1);
          const v =
            cell.formula || cell.type === Excel.ValueType.Formula
              ? (cell.result ?? "#بدون‌نتیجه")
              : cell.value;
          return v instanceof Date
            ? v.toISOString().slice(0, 10)
            : String(v ?? "");
        }),
      );
    }
    return table;
  }
  return parse(file, {
    bom: true,
    relax_column_count: true,
    max_record_size: 16000,
    to: 1002,
  }) as string[][];
}
type Parsed = {
  line: number;
  values: Record<string, string>;
  duplicate: boolean;
  error?: string;
  month?: string;
};
export async function preview(db: DB, p: Input) {
  check(["ریال", "تومان"].includes(str(p.unit)), "واحد را مشخص کنید");
  const file = Buffer.from(str(p.file, 2800000).split(",").pop()!, "base64"),
    id = "import:" + digest(file);
  if (await get(db, id)) return { id, replay: true, rows: [], totals: {} };
  const [head, ...table] = await rows(file, p.sheet ? str(p.sheet) : undefined);
  check(head && table.length && table.length <= 1000, "حداکثر هزار ردیف");
  const map = { ...headers };
  for (const pair of String(p.map || "")
    .split(/[,،]/)
    .filter(Boolean)) {
    const [key, name] = pair.split("=").map((t) => t.trim()),
      field = Object.keys(map).find((k) => headers[k] === key);
    check(field && name, "نگاشت ستون نامعتبر");
    map[field] = name;
  }
  const before: Record<string, number> = {},
    result: Parsed[] = [],
    seen = new Set<string>(),
    totals: Record<string, number> = {};
  for (const [i, row] of table.entries()) {
    const values = Object.fromEntries(
      Object.entries(map).map(([k, h]) => [
        k,
        digits(row[head.findIndex((x) => x.trim() === h)]),
      ]),
    );
    const r: Parsed = { line: i + 2, values, duplicate: false };
    try {
      check(
        !row.some((x) => x.startsWith("=") || x.includes("#بدون‌نتیجه")),
        "فرمول بدون نتیجه معتبر",
      );
      check(
        Object.hasOwn(categories, values.category) &&
          ["بانک", "صندوق", "پرداختنی"].includes(values.account),
        "دسته یا حساب نامعتبر",
      );
      const date = day(values.date),
        month = period(date.toJSDate()),
        n = num(values.amount);
      check(date <= local() && n !== 0, "تاریخ آینده یا مبلغ صفر");
      const amount = num(Math.abs(n) / (p.unit === "ریال" ? 10 : 1), 1);
      if (n < 0)
        check(
          p.sign === "منفی خروجی" &&
            !["سرمایه", "وام", "رویداد", "فروش دیگر"].includes(values.category),
          "علامت مبلغ را بررسی کنید",
        );
      values.amount = String(amount);
      if (values.category === "دارایی") {
        str(values.title);
        num(values.life, 1);
        values.residual = String(
          num(num(values.residual) / (p.unit === "ریال" ? 10 : 1), 0, amount),
        );
      }
      if (values.state)
        check(
          values.state ===
            (values.account === "پرداختنی" ? "پرداختنی" : "پرداخت شده"),
          "وضعیت با حساب ناسازگار است",
        );
      const at =
        values.category === "اجاره"
          ? { gte: month.start, lt: month.end }
          : { gte: date.toJSDate(), lt: date.plus({ days: 1 }).toJSDate() };
      const k =
        (values.category === "اجاره" ? month.key : date.toISODate()) +
        ":" +
        values.category +
        ":" +
        amount;
      r.duplicate =
        seen.has(k) ||
        !!(await db.journalLine.count({
          where: {
            entry: { at },
            amount: { in: [amount, -amount] },
            account: categories[values.category],
          },
        })) ||
        !!(await db.expense.count({ where: { amount, paidAt: at } }));
      seen.add(k);
      r.month = month.key;
      const group = month.key + " • " + values.category;
      if (!(group in before))
        before[group] = num(
          (
            await db.journalLine.aggregate({
              _sum: { amount: true },
              where: {
                account: categories[values.category],
                entry: { at: { gte: month.start, lt: month.end } },
              },
            })
          )._sum.amount ?? 0,
        );
      const direction = [
        "سرمایه",
        "وام",
        "رویداد",
        "فروش دیگر",
        "فروش اشتراک",
        "مصرف اشتراک",
      ].includes(values.category)
        ? -1
        : 1;
      totals[group] = num((totals[group] || 0) + direction * amount);
    } catch (e) {
      r.error = e instanceof Fault ? e.message : "خطای ردیف";
    }
    result.push(r);
  }
  const hash = digest(
    JSON.stringify([
      id,
      p.unit,
      p.sheet,
      p.map,
      p.sign,
      result,
      before,
      totals,
    ]),
  );
  return { id, replay: false, rows: result, totals, before, hash };
}
export async function importer(db: DB, a: Actor, action: string, p: Input) {
  role(a, "manager");
  if (action === "undo") {
    const batch = await get(db, str(p.id));
    check(batch?.kind === "import" && batch.state === "active", "دسته نامعتبر");
    const reason = str(p.reason);
    const entries = await db.journalEntry.findMany({
      where: { source: { startsWith: batch.id + ":" }, action: "book" },
      include: { lines: true },
    });
    for (const e of entries) {
      const asset = await db.asset.findFirst({ where: { invoice: e.source } });
      if (asset) {
        check(
          !asset.disposed &&
            !(await db.document.count({
              where: { owner: asset.id, kind: "depreciation" },
            })),
          "دارایی دارای گردش است",
        );
        await db.asset.update({
          where: { id: asset.id },
          data: { disposed: new Date() },
        });
      }
      await post(
        db,
        a.id,
        e.source,
        "undo",
        reason,
        Object.fromEntries(e.lines.map((l) => [l.account, -num(l.amount)])),
        new Date(),
        e.policy,
        e.id,
      );
    }
    return revise(db, batch, p.version, "reversed");
  }
  const result = await preview(db, p);
  if (action === "preview" || result.replay) return result;
  check(
    p.hash === result.hash,
    "مقادیر یا سوابق تغییر کرده‌اند، پیش‌نمایش را تکرار کنید",
    409,
  );
  check(p.confirm === true && p.id === result.id, "تطبیق و تأیید لازم است");
  const skip = digits(p.skip).split(/[,،]/).map(Number),
    accept = digits(p.accept).split(/[,،]/).map(Number);
  const included = result.rows.filter((r) => !skip.includes(r.line));
  check(
    included.length &&
      included.every(
        (r) => !r.error && (!r.duplicate || accept.includes(r.line)),
      ),
    "موارد تکراری یا خطادار بررسی نشده‌اند",
    409,
  );
  await add(
    db,
    "import",
    a.id,
    {
      ...result,
      skip,
      accept,
      reason: str(p.reason),
      unit: p.unit,
      sheet: p.sheet,
      map: p.map,
    },
    result.id,
  );
  for (const row of included)
    await book(db, a.id, result.id + ":" + row.line, row.values);
  return { id: result.id, count: included.length };
}
