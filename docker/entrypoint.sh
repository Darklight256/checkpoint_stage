#!/bin/sh
set -e

if [ "$NODE_ENV" = "production" ]; then exec node server.js; fi
# Push schema (creates DB if missing, adds new columns/tables; safe to re-run)
echo "▸ Syncing database schema..."
node ./node_modules/prisma/build/index.js db push --skip-generate

# Seed only on first run (when no users exist)
if [ "$SEED_ON_BOOT" = "1" ]; then
  echo "▸ Seeding default data..."
  node -e "
    const { PrismaClient } = require('@prisma/client');
    const { createHash } = require('crypto');
    const p = new PrismaClient();
    (async () => {
      const u = await p.user.count();
      if (u > 0) { console.log('  (users exist, skipping seed)'); process.exit(0); }
      const hash = (s) => createHash('sha256').update(s + '::gamenet-salt').digest('hex');
      const pw = process.env.DEFAULT_OPERATOR_PASSWORD;
      if (!pw || pw.length < 14) throw Error('A strong temporary development password is required');
      await p.user.createMany({ data: [
        { fullName: 'مدیر', username: 'admin', passwordHash: hash(pw), role: 'manager' },
        { fullName: 'کارمند گیم‌نت', username: 'worker', passwordHash: hash(pw), role: 'worker' },
      ]});
      await p.tariff.create({ data: {
        name: 'تعرفه استاندارد', isDefault: true, pricingMode: 'flat', perPersonRates: '[]',
        hourlyRate: 80000, minimumCharge: 20000,
        billingUnit: 15, roundingRule: 'up', extraPersonRate: 20000,
        timeRules: '[]', categoryRates: '{\"normal\":1,\"vip\":1.2}',
      }});
      console.log('  ✓ seeded admin + worker');
    })().finally(() => p.\$disconnect());
  "
fi

if [ "$SEED_DEMO_DATA" = "1" ]; then
  echo "▸ Preparing staging demo data..."
  node ./scripts/seed-demo.cjs
fi

echo "▸ Starting server on :${PORT}..."
exec node server.js
