const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { PrismaClient } = require("@prisma/client");
const { seedDemo } = require("./seed-demo.cjs");

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "checkpoint-demo-test-"));
  const dbPath = path.join(dir, "test.db");
  // Prisma 5's Windows schema engine needs an existing SQLite file for db push.
  fs.writeFileSync(dbPath, "");
  const url = "file:" + dbPath.replaceAll("\\", "/");
  const env = { ...process.env, DATABASE_URL: url };
  const setup = spawnSync(process.execPath, [
    require.resolve("prisma/build/index.js"), "db", "push", "--skip-generate",
    "--schema", path.resolve(__dirname, "../prisma/schema.prisma"),
  ], { env, encoding: "utf8" });
  assert.equal(setup.status, 0, setup.stderr || setup.stdout);
  const db = new PrismaClient({ datasources: { db: { url } } });
  try {
    const disabled = spawnSync(process.execPath, [path.join(__dirname, "seed-demo.cjs")], {
      env: { ...env, SEED_DEMO_DATA: "0" }, encoding: "utf8",
    });
    assert.equal(disabled.status, 0, disabled.stderr);
    assert.equal(await db.device.count(), 0, "disabled seed must create no fixtures");

    // A failure after devices/games are inserted must roll back all earlier writes.
    await db.$executeRawUnsafe("CREATE TRIGGER reject_demo BEFORE INSERT ON MenuItem WHEN NEW.id = 'demo-stage-menu-water' BEGIN SELECT RAISE(ABORT, 'test seed failure'); END");
    await assert.rejects(seedDemo(db));
    assert.equal(await db.device.count(), 0);
    assert.equal(await db.tariff.count(), 0);
    assert.equal(await db.platform.count(), 0);
    assert.equal(await db.game.count(), 0);
    await db.$executeRawUnsafe("DROP TRIGGER reject_demo");

    await db.user.create({ data: { id: "existing-manager", fullName: "Existing", username: "existing", passwordHash: "keep-existing-hash", role: "manager" } });
    await db.tariff.create({ data: { id: "existing-tariff", name: "Existing", hourlyRate: 75000, isDefault: true } });
    await db.device.create({ data: { id: "existing-device", name: "Existing", label: "EXISTING", status: "in_use", depositPercent: 0 } });
    await db.customer.create({ data: { id: "existing-customer", fullName: "Existing" } });
    await db.setting.create({ data: { key: "reservationEnabled", value: "false" } });

    const summary = await seedDemo(db);
    assert.deepEqual(summary, { devices: 6, platforms: 3, games: 6, tariffs: 2, menuItems: 4, customers: 3 });
    const counts = async () => Promise.all([
      db.device.count(), db.platform.count(), db.game.count(), db.tariff.count(),
      db.menuItem.count(), db.customer.count(), db.deviceGame.count(),
    ]);
    const firstCounts = await counts();
    assert.deepEqual(firstCounts.slice(0, 6), [7, 3, 6, 3, 4, 4]);
    assert.equal(await db.deviceGame.count(), 22, "all sample games must be linked to their supported devices");
    assert.equal(await db.tariff.count({ where: { isDefault: true } }), 1);
    assert.equal((await db.setting.findUnique({ where: { key: "reservationEnabled" } })).value, "false");
    assert.equal(await db.device.count({ where: { id: { startsWith: "demo-stage-device-" }, depositPercent: null } }), 6);

    // Reproduce records left by the previous seed, then upgrade them once.
    await db.device.update({ where: { id: "demo-stage-device-ps5-1" }, data: { depositPercent: 0 } });
    await db.device.update({ where: { id: "demo-stage-device-ps5-2" }, data: { depositPercent: 25 } });
    await db.setting.delete({ where: { key: "demoStageDepositDefaultV2" } });
    await seedDemo(db);
    assert.equal((await db.device.findUnique({ where: { id: "demo-stage-device-ps5-1" } })).depositPercent, null);
    assert.equal((await db.device.findUnique({ where: { id: "demo-stage-device-ps5-2" } })).depositPercent, 25);
    assert.equal((await db.device.findUnique({ where: { id: "existing-device" } })).depositPercent, 0);

    // A later operator choice of 0% must survive future restarts.
    await db.device.update({ where: { id: "demo-stage-device-ps5-1" }, data: { depositPercent: 0 } });

    await db.device.update({ where: { id: "demo-stage-device-ps5-1" }, data: { name: "Renamed by operator", status: "in_use", reservable: false } });
    await db.menuItem.update({ where: { id: "demo-stage-menu-water" }, data: { stock: 7, price: 12000 } });
    await db.customer.update({ where: { id: "demo-stage-customer-1" }, data: { fullName: "Renamed customer" } });
    const restart = spawnSync(process.execPath, [path.join(__dirname, "seed-demo.cjs")], {
      env: { ...env, SEED_DEMO_DATA: "1" }, encoding: "utf8",
    });
    assert.equal(restart.status, 0, restart.stderr);
    assert.match(restart.stdout, /Staging demo data ready/);
    assert.deepEqual(await counts(), firstCounts, "restarts must not duplicate fixtures");
    const edited = await db.device.findUnique({ where: { id: "demo-stage-device-ps5-1" } });
    assert.equal(edited.name, "Renamed by operator");
    assert.equal(edited.status, "in_use");
    assert.equal(edited.reservable, false);
    assert.equal(edited.depositPercent, 0);
    assert.equal((await db.menuItem.findUnique({ where: { id: "demo-stage-menu-water" } })).stock, 7);
    assert.equal((await db.menuItem.findUnique({ where: { id: "demo-stage-menu-water" } })).price, 12000);
    assert.equal((await db.customer.findUnique({ where: { id: "demo-stage-customer-1" } })).fullName, "Renamed customer");
    assert.equal((await db.user.findUnique({ where: { id: "existing-manager" } })).passwordHash, "keep-existing-hash");
    assert.equal((await db.device.findUnique({ where: { id: "existing-device" } })).status, "in_use");
    assert.equal(await db.user.count(), 1);
    assert.equal(await db.session.count(), 0);
    assert.equal(await db.payment.count(), 0);
    assert.equal(await db.invoice.count(), 0);
    assert.equal(await db.customer.count({ where: { id: { startsWith: "demo-stage-" }, phone: { not: null } } }), 0);

    // With no persisted preference, reservation setup is created on first boot.
    await db.setting.delete({ where: { key: "reservationEnabled" } });
    await seedDemo(db);
    assert.equal((await db.setting.findUnique({ where: { key: "reservationEnabled" } })).value, "true");
    console.log("PASS: opt-out, transaction rollback, complete catalog, repeat runs, preserved edits/settings/users, and no financial records.");
  } finally {
    await db.$disconnect();
    for (const suffix of ["", "-journal", "-wal", "-shm"]) {
      fs.rmSync(dbPath + suffix, { force: true });
    }
    fs.rmdirSync(dir);
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
