// Staging fixtures only. Stable IDs and empty updates preserve operator edits.
const { PrismaClient } = require("@prisma/client");

const PREFIX = "demo-stage-";
const id = (name) => PREFIX + name;

async function seedDemo(prisma) {
  if(process.env.NODE_ENV==="production")throw new Error("نمونه در محیط اصلی ممنوع است");
  return prisma.$transaction(async (db) => {
    const defaultTariff = await db.tariff.findFirst({ where: { isDefault: true } });
    await db.tariff.upsert({
      where: { id: id("tariff-standard") },
      update: {},
      create: {
        id: id("tariff-standard"), name: "تعرفه آزمایشی استاندارد",
        isDefault: !defaultTariff, hourlyRate: 80000, extraPersonRate: 20000,
        billingUnit: 15, categoryRates: JSON.stringify({ normal: 1, vip: 1.5 }),
      },
    });
    await db.tariff.upsert({
      where: { id: id("tariff-group") },
      update: {},
      create: {
        id: id("tariff-group"), name: "تعرفه آزمایشی گروهی",
        hourlyRate: 120000, pricingMode: "tiered",
        perPersonRates: JSON.stringify([120000, 100000, 80000]), billingUnit: 60,
      },
    });

    const platforms = [
      { key: "ps5", name: "پلی‌استیشن ۵ — آزمایشی", shortName: "PS5", icon: "🎮", color: "#3b82f6" },
      { key: "ps4", name: "پلی‌استیشن ۴ — آزمایشی", shortName: "PS4", icon: "🕹️", color: "#6366f1" },
      { key: "pc", name: "کامپیوتر — آزمایشی", shortName: "PC", icon: "💻", color: "#10b981" },
    ];
    for (const [sortOrder, platform] of platforms.entries()) {
      const { key, ...data } = platform;
      await db.platform.upsert({
        where: { id: id("platform-" + key) }, update: {},
        create: { id: id("platform-" + key), ...data, sortOrder, tariffId: id("tariff-standard") },
      });
    }

    const devices = [
      { key: "ps5-1", platform: "ps5", name: "پلی‌استیشن ۵ شماره ۱ — آزمایشی", label: "DEMO-PS5-1", maxPlayers: 4 },
      { key: "ps5-2", platform: "ps5", name: "پلی‌استیشن ۵ شماره ۲ — آزمایشی", label: "DEMO-PS5-2", maxPlayers: 4 },
      { key: "ps5-vip", platform: "ps5", name: "پلی‌استیشن VIP — آزمایشی", label: "DEMO-VIP", maxPlayers: 4, category: "vip" },
      { key: "ps4-1", platform: "ps4", name: "پلی‌استیشن ۴ — آزمایشی", label: "DEMO-PS4", maxPlayers: 4 },
      { key: "pc-1", platform: "pc", name: "کامپیوتر شماره ۱ — آزمایشی", label: "DEMO-PC1", maxPlayers: 1 },
      { key: "pc-2", platform: "pc", name: "کامپیوتر شماره ۲ — آزمایشی", label: "DEMO-PC2", maxPlayers: 1 },
    ];
    for (const [sortOrder, device] of devices.entries()) {
      const { key, platform, ...data } = device;
      await db.device.upsert({
        where: { id: id("device-" + key) }, update: {},
        create: {
          id: id("device-" + key), ...data, sortOrder, platformId: id("platform-" + platform),
          color: platforms.find((p) => p.key === platform).color,
          depositPercent: null,
        },
      });
    }

    // Older staging fixtures explicitly overrode the shop-wide deposit with 0%.
    // Upgrade only those known fixtures once; later operator overrides are preserved.
    const depositUpgradeKey = "demoStageDepositDefaultV2";
    if (!(await db.setting.findUnique({ where: { key: depositUpgradeKey } }))) {
      await db.device.updateMany({
        where: {
          id: { in: devices.map((device) => id("device-" + device.key)) },
          depositPercent: 0,
        },
        data: { depositPercent: null },
      });
      await db.setting.create({ data: { key: depositUpgradeKey, value: "true" } });
    }

    const games = [
      { key: "fc25", title: "EA SPORTS FC 25", genre: "فوتبال", maxPlayers: 4, platforms: ["ps5", "ps4"] },
      { key: "tekken8", title: "Tekken 8", genre: "مبارزه‌ای", maxPlayers: 2, platforms: ["ps5", "pc"] },
      { key: "mk1", title: "Mortal Kombat 1", genre: "مبارزه‌ای", maxPlayers: 2, platforms: ["ps5"] },
      { key: "gta5", title: "GTA V", genre: "اکشن", maxPlayers: 1, platforms: ["ps5", "ps4", "pc"] },
      { key: "valorant", title: "Valorant", genre: "شوتر", maxPlayers: 1, platforms: ["pc"] },
      { key: "cs2", title: "Counter-Strike 2", genre: "شوتر", maxPlayers: 1, platforms: ["pc"] },
    ];
    for (const [sortOrder, game] of games.entries()) {
      const { key, platforms: supportedPlatforms, ...data } = game;
      await db.game.upsert({
        where: { id: id("game-" + key) }, update: {},
        create: { id: id("game-" + key), ...data, sortOrder, description: "بازی نمونه برای تست staging" },
      });
      for (const device of devices.filter((d) => supportedPlatforms.includes(d.platform))) {
        const pair = { deviceId: id("device-" + device.key), gameId: id("game-" + key) };
        await db.deviceGame.upsert({ where: { deviceId_gameId: pair }, update: {}, create: pair });
      }
    }

    const menu = [
      { key: "water", name: "آب‌معدنی — آزمایشی", category: "drink", price: 10000, stock: 30 },
      { key: "cola", name: "نوشابه — آزمایشی", category: "drink", price: 25000, stock: 20 },
      { key: "chips", name: "چیپس — آزمایشی", category: "snack", price: 35000, stock: 15 },
      { key: "sandwich", name: "ساندویچ — آزمایشی", category: "snack", price: 95000, stock: 10 },
    ];
    for (const [sortOrder, item] of menu.entries()) {
      const { key, ...data } = item;
      await db.menuItem.upsert({
        where: { id: id("menu-" + key) }, update: {}, create: { id: id("menu-" + key), ...data, sortOrder },
      });
    }
    for (let n = 1; n <= 3; n++) {
      await db.customer.upsert({
        where: { id: id("customer-" + n) }, update: {},
        create: {
          id: id("customer-" + n), fullName: "مشتری آزمایشی " + n,
          tags: JSON.stringify(["آزمایشی"]), notes: "داده نمونه staging؛ شماره تلفن واقعی ندارد.",
        },
      });
    }

    // Create only when unset; respect an existing choice to disable reservations.
    await db.setting.upsert({
      where: { key: "reservationEnabled" }, update: {},
      create: { key: "reservationEnabled", value: JSON.stringify(true) },
    });
    return { devices: devices.length, platforms: platforms.length, games: games.length, tariffs: 2, menuItems: menu.length, customers: 3 };
  }, { timeout: 30000 });
}

module.exports = { seedDemo };

if (require.main === module) {
  if (process.env.SEED_DEMO_DATA !== "1") {
    console.log("Staging demo seed disabled (SEED_DEMO_DATA != 1).");
  } else {
    const prisma = new PrismaClient();
    seedDemo(prisma)
      .then((summary) => console.log("Staging demo data ready:", JSON.stringify(summary)))
      .catch((error) => { console.error("Staging demo seed failed:", error.message); process.exitCode = 1; })
      .finally(() => prisma.$disconnect());
  }
}
