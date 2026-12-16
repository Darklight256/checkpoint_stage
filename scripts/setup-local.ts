import { prisma } from "../src/lib/prisma";
import { hashPassword } from "../src/lib/auth";
import { check } from "../src/lib/v2/core";
async function setup() {
  const password = process.env.CHECKPOINT_LOCAL_PASSWORD;
  check(
    process.env.NODE_ENV !== "production" &&
      process.env.DATABASE_URL?.startsWith("file:") &&
      password &&
      password.length >= 14,
    "پایگاه آزمایشی و رمز قوی لازم است",
  );
  const user = await prisma.user.create({
    data: {
      role: "manager",
      username: "local-review",
      fullName: "مدیر آزمایش",
      passwordHash: hashPassword(password),
    },
  });
  console.log(user.username);
}
setup().finally(() => prisma.$disconnect());
