import { readFileSync, statSync } from "node:fs";
import { prisma } from "../src/lib/prisma";
import { check, command, digest } from "../src/lib/v2/core";
import { parseArchive, stageArchive } from "../src/lib/v2/archive";
async function main() {
  const [path, confirmed] = process.argv.slice(2);
  check(
    path && statSync(path).size <= 2100000,
    "مسیر پرونده اکسل معتبر لازم است",
  );
  const file = readFileSync(path);
  if (!confirmed) {
    const { hash, payload } = await parseArchive(file);
    console.log(JSON.stringify({ hash, summary: payload.summary }, null, 2));
    return;
  }
  const url = process.env.DATABASE_URL || "";
  check(
    process.env.NODE_ENV !== "production" &&
      process.env.CHECKPOINT_SANDBOX === "1" &&
      process.env.CHECKPOINT_V2 === "1" &&
      url.startsWith("file:/") &&
      statSync(url.slice(5)).isFile(),
    "پایگاه جداگانه آزمایش لازم است",
  );
  const actor = { role: "manager", id: "offline-archive" };
  const result = await command(
    actor,
    "stage:" + digest(digest(file) + ":" + confirmed),
    "stageArchive",
    { confirmed, sha: digest(file) },
    (tx) => stageArchive(tx, actor, file, confirmed),
  );
  console.log(JSON.stringify(result));
}
main()
  .catch(() => {
    console.error("بررسی مسیر، ساختار فایل، هش یا محیط ناموفق بود");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
