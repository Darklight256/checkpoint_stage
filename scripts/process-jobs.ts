import { command, check, enabled } from "../src/lib/v2/core";
import { maintain } from "../src/lib/v2/jobs";
import { prisma } from "../src/lib/prisma";
async function main() {
  check(
    enabled() && process.env.NODE_ENV !== "production",
    "فقط در محیط آزمایش",
  );
  const actor = { role: "system", id: "service" };
  console.log(
    await command(
      actor,
      "jobs:" + Math.floor(Date.now() / 60000),
      "maintenance",
      {},
      (tx) => maintain(tx, actor.id),
    ),
  );
}
main().finally(() => prisma.$disconnect());
