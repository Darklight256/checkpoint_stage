import { prisma } from "../src/lib/prisma";
import { balance, num, post, check } from "../src/lib/v2/core";
async function run() {
  const commit = process.argv.includes("--commit");
  await prisma.$transaction(
    async (db) => {
      const invalid: string[] = [];
      for (const [table, column] of [
        ["Customer", "walletBalance"],
        ["Payment", "amount"],
        ["Expense", "amount"],
        ["Invoice", "totalAmount"],
        ["Invoice", "paidAmount"],
        ["Invoice", "depositApplied"],
        ["Reservation", "depositAmount"],
      ]) {
        const rows = await db.$queryRawUnsafe<{ id: string }[]>(
          `SELECT id FROM "${table}" WHERE "${column}"<>CAST("${column}" AS INTEGER) OR "${column}"<0 OR "${column}">900000000000000`,
        );
        for (const row of rows)
          invalid.push(table + "." + column + " " + row.id);
      }
      console.log({ invalid });
      check(!invalid.length, "ابتدا مغایرت‌ها را بررسی کنید");
      const customers = await db.customer.findMany({
        select: { id: true, walletBalance: true },
      });
      for (const c of customers) {
        const account = "paid:" + c.id,
          amount = num(c.walletBalance, 0);
        const opening = await db.journalEntry.findUnique({
          where: { source_action: { source: c.id, action: "opening" } },
        });
        if (!opening && amount && commit && (await balance(db, account)) === 0)
          await post(
            db,
            "migration",
            c.id,
            "opening",
            "مانده تأییدشده آغاز دوره",
            { [account]: -amount, opening: amount },
          );
        if (commit || opening)
          check((await balance(db, account)) === -amount, "مغایرت کیف " + c.id);
      }
      console.log({
        commit,
        customers: customers.length,
        total: customers.reduce((s, c) => s + c.walletBalance, 0),
      });
    },
    { timeout: 120000 },
  );
}
run().finally(() => prisma.$disconnect());
