if(process.env.NODE_ENV==="production")throw new Error("نمونه در محیط اصلی ممنوع است")
import { PrismaClient } from "@prisma/client";
import { createHash } from "crypto";

const prisma = new PrismaClient();

function hashPassword(password: string): string {
  return createHash("sha256").update(password + "::gamenet-salt").digest("hex");
}

async function main() {
  // ─── Users ───
  const userCount = await prisma.user.count();
  if (userCount === 0) {
    const password=process.env.CHECKPOINT_LOCAL_PASSWORD;
    if(!password || password.length<14) throw new Error("رمز آزمایشی قوی لازم است")
    await prisma.user.createMany({
      data: [
        {
          fullName: "مدیر",
          username: "admin",
          passwordHash: hashPassword(password),
          role: "manager",
        },
        {
          fullName: "اپراتور",
          username: "operator",
          passwordHash: hashPassword(password),
          role: "operator",
        },
        {
          fullName: "کارمند گیم‌نت",
          username: "worker",
          passwordHash: hashPassword(password),
          role: "worker",
        },
      ],
    });
    console.log("✓ Users seeded");
  }

  // ─── Default tariff ───
  const tariffCount = await prisma.tariff.count();
  if (tariffCount === 0) {
    await prisma.tariff.create({
      data: {
        name: "تعرفه استاندارد",
        isDefault: true,
        pricingMode: "flat",
        perPersonRates: "[]",
        hourlyRate: 80000,
        minimumCharge: 20000,
        billingUnit: 15,
        roundingRule: "up",
        extraPersonRate: 20000,
        timeRules: JSON.stringify([
          {
            name: "ساعات شلوغ شب",
            daysOfWeek: [3, 4, 5, 6], // Wed-Fri (Persian week)
            startTime: "20:00",
            endTime: "23:59",
            multiplier: 1.3,
          },
        ]),
        categoryRates: JSON.stringify({ vip: 1.2, normal: 1.0 }),
      },
    });
    // Example tiered tariff: 1st person 120k, 2nd 100k, rest 80k per hour
    await prisma.tariff.create({
      data: {
        name: "تعرفه گروهی (پلکانی)",
        isDefault: false,
        pricingMode: "tiered",
        perPersonRates: JSON.stringify([120000, 100000, 80000]),
        hourlyRate: 120000,
        minimumCharge: 30000,
        billingUnit: 15,
        roundingRule: "up",
        extraPersonRate: 0,
        timeRules: "[]",
        categoryRates: JSON.stringify({ vip: 1.2, normal: 1.0 }),
      },
    });
    console.log("✓ Tariffs seeded (flat + tiered)");
  }

  // ─── Devices ───
  const deviceCount = await prisma.device.count();
  if (deviceCount === 0) {
    const colors = ["#3b82f6", "#10b981", "#f59e0b", "#ef4444", "#a855f7", "#06b6d4"];
    for (let i = 1; i <= 6; i++) {
      await prisma.device.create({
        data: {
          name: `پلی‌استیشن ${i}`,
          label: `PS${i}`,
          category: i <= 4 ? "normal" : "vip",
          color: colors[i - 1],
          sortOrder: i,
        },
      });
    }
    console.log("✓ 6 devices seeded (4 normal, 2 VIP)");
  }

  // ─── Menu items ───
  const menuCount = await prisma.menuItem.count();
  if (menuCount === 0) {
    await prisma.menuItem.createMany({
      data: [
        { name: "نوشابه قوطی", category: "drink", price: 25000, sortOrder: 1 },
        { name: "آب‌معدنی", category: "drink", price: 10000, sortOrder: 2 },
        { name: "ردبول", category: "drink", price: 65000, sortOrder: 3 },
        { name: "چیپس", category: "snack", price: 35000, sortOrder: 4 },
        { name: "پفک", category: "snack", price: 15000, sortOrder: 5 },
        { name: "ساندویچ سرد", category: "snack", price: 95000, sortOrder: 6 },
      ],
    });
    console.log("✓ Menu items seeded");
  }

  // ─── Sample customers ───
  const customerCount = await prisma.customer.count();
  if (customerCount === 0) {
    await prisma.customer.createMany({
      data: [
        { fullName: "علی محمدی", phone: "09121234567", tags: JSON.stringify(["VIP"]) },
        { fullName: "رضا احمدی", phone: "09131111111", tags: JSON.stringify(["وفادار"]) },
        { fullName: "سارا کریمی", phone: "09122222222", tags: JSON.stringify([]) },
      ],
    });
    console.log("✓ Sample customers seeded");
  }

  // ─── Online reservation catalog (dev only; production uses /admin/games) ───
  const platformCount = await prisma.platform.count();
  if (platformCount === 0) {
    const ps5 = await prisma.platform.create({
      data: { name: "پلی‌استیشن ۵", shortName: "PS5", icon: "🎮", color: "#3b82f6", sortOrder: 1 },
    });
    const ps4 = await prisma.platform.create({
      data: { name: "پلی‌استیشن ۴", shortName: "PS4", icon: "🕹️", color: "#6366f1", sortOrder: 2 },
    });
    const pc = await prisma.platform.create({
      data: { name: "کامپیوتر", shortName: "PC", icon: "💻", color: "#10b981", sortOrder: 3 },
    });

    // Existing PS1..PS6 (incl. the VIP ones) are PS5 consoles.
    await prisma.device.updateMany({
      where: { label: { in: ["PS1", "PS2", "PS3", "PS4", "PS5", "PS6"] } },
      data: { platformId: ps5.id },
    });

    const extraDevices = [
      { name: "پلی‌استیشن ۴ - ۱", label: "P4-1", platformId: ps4.id, color: "#6366f1", maxPlayers: 4 },
      { name: "پلی‌استیشن ۴ - ۲", label: "P4-2", platformId: ps4.id, color: "#6366f1", maxPlayers: 4 },
      { name: "کامپیوتر ۱", label: "PC1", platformId: pc.id, color: "#10b981", maxPlayers: 2 },
      { name: "کامپیوتر ۲", label: "PC2", platformId: pc.id, color: "#10b981", maxPlayers: 2 },
    ];
    const lastSort = await prisma.device.aggregate({ _max: { sortOrder: true } });
    let sort = lastSort._max.sortOrder ?? 0;
    for (const d of extraDevices) {
      const existing = await prisma.device.findFirst({ where: { label: d.label } });
      if (existing) {
        await prisma.device.update({ where: { id: existing.id }, data: { platformId: d.platformId } });
      } else {
        await prisma.device.create({ data: { ...d, category: "normal", sortOrder: ++sort } });
      }
    }

    const games: { title: string; genre: string; maxPlayers: number; platforms: string[] }[] = [
      { title: "EA SPORTS FC 25", genre: "فوتبال", maxPlayers: 4, platforms: [ps5.id, ps4.id] },
      { title: "Mortal Kombat 1", genre: "مبارزه‌ای", maxPlayers: 2, platforms: [ps5.id] },
      { title: "Tekken 8", genre: "مبارزه‌ای", maxPlayers: 2, platforms: [ps5.id, pc.id] },
      { title: "Call of Duty: Black Ops 6", genre: "شوتر", maxPlayers: 2, platforms: [ps5.id, ps4.id, pc.id] },
      { title: "GTA V", genre: "اکشن / جهان‌باز", maxPlayers: 1, platforms: [ps5.id, ps4.id, pc.id] },
      { title: "Fortnite", genre: "بتل رویال", maxPlayers: 2, platforms: [ps5.id, ps4.id, pc.id] },
      { title: "PES 2021", genre: "فوتبال", maxPlayers: 4, platforms: [ps4.id] },
      { title: "Valorant", genre: "شوتر تاکتیکی", maxPlayers: 1, platforms: [pc.id] },
      { title: "Counter-Strike 2", genre: "شوتر تاکتیکی", maxPlayers: 1, platforms: [pc.id] },
    ];
    for (const [i, g] of games.entries()) {
      const game = await prisma.game.create({
        data: { title: g.title, genre: g.genre, maxPlayers: g.maxPlayers, sortOrder: i + 1 },
      });
      const devices = await prisma.device.findMany({
        where: { platformId: { in: g.platforms } },
        select: { id: true },
      });
      await prisma.deviceGame.createMany({ data: devices.map((d) => ({ deviceId: d.id, gameId: game.id })) });
    }

    await prisma.setting.upsert({
      where: { key: "reservationEnabled" },
      create: { key: "reservationEnabled", value: JSON.stringify(true) },
      update: { value: JSON.stringify(true) },
    });
    console.log("✓ Reservation catalog seeded (3 platforms, 9 games) + reservationEnabled");
  }

  // ─── Default settings ───
  await prisma.setting.upsert({
    where: { key: "shopName" },
    create: { key: "shopName", value: JSON.stringify("گیم نت چک‌پوینت") },
    update: {},
  });

  console.log("\n✅ Seed complete");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
