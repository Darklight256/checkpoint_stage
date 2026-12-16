const { chromium } = require("playwright-core");
const { PrismaClient } = require("@prisma/client");
const { randomUUID, createHash } = require("node:crypto");
const { spawn } = require("node:child_process");
const assert = require("node:assert/strict");
const path = require("node:path");
assert.match(
  process.env.DATABASE_URL || "",
  /^file:.*\/checkpoint-[\w-]+\/qa.db$/,
);
const db = new PrismaClient();
const port = 3237,
  base = "http://127.0.0.1:" + port,
  web = "http://127.0.0.1:5137";
const { cpSync } = require("node:fs");
cpSync(".next/static", ".next/standalone/.next/static", { recursive: true });
cpSync("public", ".next/standalone/public", { recursive: true });
const srv = spawn(process.execPath, [".next/standalone/server.js"], {
  env: {
    ...process.env,
    PORT: String(port),
    HOSTNAME: "127.0.0.1",
    CHECKPOINT_V2: "1",
    CHECKPOINT_SANDBOX: "1",
    NODE_ENV: "production",
  },
  stdio: "inherit",
});
const vite = spawn(
  process.execPath,
  [
    "node_modules/vite/bin/vite.js",
    "--host",
    "127.0.0.1",
    "--port",
    "5137",
    "--strictPort",
  ],
  { cwd: "mobile", stdio: "inherit" },
);
const digest = (x) => createHash("sha256").update(x).digest("hex");
let browser;
async function start() {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  for (const url of [web, base + "/login"]) {
    for (let attempt = 0; attempt < 60; attempt++) {
      try {
        if ((await fetch(url)).ok) break;
      } catch {}
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  const errors = [];
  const shots = path.dirname(process.env.DATABASE_URL.slice(5));
  for (const [id, route, width, expected] of [
    ["boss", "/admin/center", 1366, "بودجه صدور ماه جاری"],
    ["worker", "/worker/wallet", 360, "قابل برداشت"],
    ["m0", "/account/club", 360, "ساخت کد پرداخت"],
  ]) {
    const context = await browser.newContext({
      viewport: { width, height: 820 },
      serviceWorkers: "block",
    });
    const token = randomUUID(),
      expiresAt = new Date(Date.now() + 3600000);
    if (id === "m0")
      await db.customerSession.create({
        data: { customerId: id, tokenHash: digest(token), expiresAt },
      });
    else
      await db.mobileToken.create({
        data: { userId: id, token: "web:" + digest(token), expiresAt },
      });
    await context.addCookies([
      { name: id === "m0" ? "gn_cust" : "gn_session", value: token, url: base },
    ]);
    const page = await context.newPage();
    await page.route("**/*", (route) =>
      route.request().url().startsWith(base) ? route.continue() : route.abort(),
    );
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(8500);
    await page.goto(base + route);
    await page.getByText(expected, { exact: false }).first().waitFor();
    assert.equal(await page.locator("html").getAttribute("dir"), "rtl");
    async function fit() {
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        route + " horizontal overflow",
      );
    }
    await fit();
    await page.screenshot({ path: shots + "/" + id + ".png" });
    if (id === "boss") {
      for (const [name, text] of [
        ["سوابق پیشین", "تطبیق سوابق پیشین"],
        ["لیست مشتریان ۲", "پرداخت ده‌برابر در ردیف"],
        ["کارکنان", "کارمند"],
        ["مالی", "تطبیق ردیف‌های بدون سند متناظر"],
        ["دارایی", "سوابق دارایی"],
        ["سرمایه‌گذاری", "فرض‌های اسمی"],
        ["رشد", "جذب و بازده باشگاه"],
        ["تنظیمات", "نسخه جدید سیاست‌ها"],
      ]) {
        await page.getByRole("button", { name, exact: true }).first().click();
        await page.getByText(text).first().waitFor();
        await fit();
      }
      await page
        .getByRole("button", { name: "سوابق پیشین", exact: true })
        .click();
      await page
        .getByRole("button", { name: "لیست مشتریان ۲", exact: true })
        .click();
      await page
        .getByLabel("موارد نیازمند بررسی")
        .selectOption({ label: "پرداخت ده‌برابر" });
      await page.getByText("۱ ردیف • صفحه ۱").waitFor();
      await page.setViewportSize({ width: 360, height: 800 });
      await fit();
      await page.setViewportSize({ width: 1366, height: 820 });
      console.log("PASS manager archive filters and narrow RTL");
      await page
        .getByRole("button", { name: "دفتر دریافت و پرداخت", exact: true })
        .click();
      await page
        .getByText("خلاصه دوره‌ها و مانده‌ها", { exact: false })
        .waitFor();
      await page
        .getByRole("button", { name: "اسفند ۱۴۰۴", exact: true })
        .click();
      await page
        .getByLabel("موارد نیازمند بررسی")
        .selectOption({ label: "کسری از تومان" });
      await page.getByText("۱ ردیف • صفحه ۱").waitFor();
      await page.getByText("ردیف ۳ • قبض", { exact: false }).click();
      await fit();
      await page.setViewportSize({ width: 360, height: 800 });
      await fit();
      console.log(
        "PASS cashbook tab, month drilldown, fractions and 360px RTL",
      );
      await page
        .getByRole("button", { name: "تطبیق نرم‌افزار", exact: true })
        .click();
      await page.getByText("تطبیق فاکتورهای بدون سند فروش نسخه دوم").waitFor();
      await page.getByText("فاکتورهای باز", { exact: false }).first().waitFor();
      await fit();
      console.log("PASS manager invoice reconciliation at 360px");
      const file =
        "data:application/octet-stream;base64," +
        require("fs")
          .readFileSync("docs/checkpoint-v2/sample.xlsx")
          .toString("base64");
      const preview = await context.request.post(base + "/api/v2", {
        data: { action: "preview", key: randomUUID(), file, unit: "تومان" },
      });
      assert.equal(preview.status(), 200, await preview.text());
    }
    if (id === "worker") {
      const image = await db.evidence.findFirstOrThrow({
        where: { owner: "worker" },
      });
      const addr = base + "/api/v2?receipt=" + image.id;
      assert.equal((await context.request.get(addr)).status(), 200);
      const other = await db.mobileToken.create({
        data: { token: randomUUID(), userId: "other", expiresAt },
      });
      assert.equal(
        (
          await context.request.get(addr, {
            headers: { Authorization: "Bearer " + other.token },
          })
        ).status(),
        403,
      );
      assert.equal(
        (await context.request.get(base + "/api/v2?owner=other")).status(),
        403,
      );
      assert.equal(
        (
          await context.request.post(base + "/api/v2", {
            data: { action: "book", key: randomUUID() },
          })
        ).status(),
        403,
      );
      await db.mobileToken.delete({ where: { token: "web:" + digest(token) } });
      assert.equal((await context.request.get(addr)).status(), 401);
    }
    if (id === "m0") {
      await page.getByRole("button", { name: "ساخت کد پرداخت" }).click();
      await page.getByAltText("کد قابل اسکن").waitFor();
      for (const name of ["جوایز", "سالن", "دوستان", "عضویت"]) {
        await page.getByRole("button", { name, exact: true }).first().click();
        await fit();
      }
    }
    console.log("PASS RTL", route, width);
    await context.close();
  }
  assert.deepEqual(errors, []);
  if (process.env.TEST_MOBILE_BUNDLE === "1") {
    // Exercise the same built web assets as the USB debug build, with a real
    // worker login. The HTTP transport is routed to this test's server only.
    const { scryptSync } = require("node:crypto");
    const pass = randomUUID(),
      salt = randomUUID();
    await db.user.update({
      where: { id: "worker" },
      data: {
        passwordHash: salt + ":" + scryptSync(pass, salt, 64).toString("hex"),
      },
    });
    const local = "http://127.0.0.1:3030";
    const app = await browser.newContext({
      viewport: { width: 360, height: 800 },
    });
    const mobile = await app.newPage();
    mobile.setDefaultTimeout(7500);
    const unknown = [];
    const root = path.resolve("mobile/android/app/src/main/assets/public");
    await mobile.route("**/*", async (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (url.origin !== local) {
        unknown.push(url.origin);
        return route.abort();
      }
      if (url.pathname.startsWith("/api/")) {
        const response = await app.request.fetch(
          base + url.pathname + url.search,
          {
            method: req.method(),
            headers: req.headers(),
            data: req.postDataBuffer() ?? undefined,
            maxRedirects: 0,
          },
        );
        return route.fulfill({ response });
      }
      if (url.pathname === "/" || /^\/assets\/[\w.-]+$/.test(url.pathname))
        return route.fulfill({
          path: path.join(
            root,
            url.pathname === "/" ? "index.html" : url.pathname,
          ),
        });
      return route.abort();
    });
    const returned = await db.payRequest.create({
      data: {
        owner: "worker",
        kind: "expense",
        state: "returned",
        amount: 12345,
        details: "{}",
      },
    });
    await mobile.goto(local + "/");
    await mobile.locator("#u").fill("worker");
    await mobile.locator("#p").fill(pass);
    await mobile.locator("#go").click();
    await mobile.locator(".station").first().waitFor();
    assert.equal(await mobile.locator(".station").count(), 5);
    assert.equal(await mobile.locator(".tab").count(), 4);
    assert.equal(await mobile.locator("html").getAttribute("dir"), "rtl");
    await mobile.screenshot({ path: shots + "/android-hall.png" });
    await mobile.locator('[data-view="reservations"]').click();
    await mobile.getByText("رزروهای پیش رو").waitFor();
    await mobile.locator('[data-view="wallet"]').click();
    await mobile.locator("#withdraw").waitFor();
    assert(
      await mobile.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    await mobile.screenshot({ path: shots + "/android-wallet.png" });
    const correction = mobile.locator(
      'form[data-revise="' + returned.id + '"]',
    );
    await correction.locator("input").fill("توضیح خرید");
    await correction.getByText("ارسال اصلاحیه").click();
    await correction.waitFor({ state: "detached" });
    const corrected = await db.payRequest.findUniqueOrThrow({
      where: { id: returned.id },
    });
    assert.equal(corrected.state, "pending");
    assert.equal(JSON.parse(corrected.details).note, "توضیح خرید");
    await mobile.reload();
    await mobile.locator(".station").first().waitFor();
    assert.deepEqual(unknown, []);
    await app.close();
    console.log(
      "PASS Android bundled web assets in Chromium: login, 5 stations, 4 tabs, wallet, expense revision, RTL, reload",
    );
  }
  // Isolate the WebView code in a local origin. Route all app traffic to the disposable Next server.
  const c = await browser.newContext({ viewport: { width: 360, height: 800 } });
  const token = randomUUID(),
    key = randomUUID();
  await db.mobileToken.create({
    data: { token, userId: "worker", expiresAt: new Date(Date.now() + 600000) },
  });
  const page = await c.newPage();
  await page.route("**/*", async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (url.origin === web) return route.continue();
    if (["/api/v2", "/api/mobile/sync"].includes(url.pathname)) {
      const headers = {
        "Access-Control-Allow-Origin": web,
        "Access-Control-Allow-Headers": "authorization,content-type",
        "Access-Control-Allow-Methods": "POST,GET,OPTIONS",
      };
      if (req.method() === "OPTIONS")
        return route.fulfill({ status: 200, headers });
      const response = await c.request.post(base + url.pathname, {
        headers: { Authorization: "Bearer " + token },
        data: req.postDataJSON(),
      });
      return route.fulfill({ response, headers });
    }
    return route.abort();
  });
  await page.goto(web + "/src/style.css");
  await page.evaluate(async (token) => {
    const { store } = await import("/src/store.ts");
    await store.setSession(token, { id: "worker" }, {});
    await import("/src/wallet.ts");
  }, token);
  const count = await db.evidence.count();
  const image =
    "data:image/png;base64," +
    (
      await require("sharp")({
        create: {
          width: 20,
          height: 30,
          channels: 3,
          background: { r: 220, g: 17, b: 120 },
        },
      })
        .png()
        .toBuffer()
    ).toString("base64");
  await c.setOffline(true);
  await page.evaluate(
    async ({ key, image }) => {
      const { store } = await import("/src/store.ts");
      await store.pushAction({
        type: "session_start",
        clientRef: key,
        deviceId: "d1",
        tariffId: "t",
        startedAt: new Date(Date.now() - 3600000).toISOString(),
      });
      await store.pushAction({
        type: "session_end",
        clientRef: key + "-end",
        sessionClientRef: key,
        payment: { clientRef: key + "-pay", method: "cash", fullPayment: true },
      });
      const w = await import("/src/wallet.ts");
      await w.saveDraft("worker", {
        key,
        image,
        action: "expense",
        amount: 43000,
        petty: 0,
        category: "other",
        note: "آزمایشی",
      });
    },
    { key, image },
  );
  await c.setOffline(false);
  await page.reload();
  const pending = await page.evaluate(async () => {
    const { store } = await import("/src/store.ts"),
      { apiSync } = await import("/src/api.ts"),
      { drainActions } = await import("/src/sync.ts");
    const w = await import("/src/wallet.ts");
    for (let i = 0; i < 2; i++) {
      await w.syncDrafts();
      await drainActions({
        getActions: store.pendingActions,
        removeAcked: store.removeActions,
        sync: apiSync,
        maxCount: 200,
        maxBytes: 6000000,
      });
    }
    return store.pendingActions();
  });
  assert.deepEqual(pending, []);
  assert.equal(await db.evidence.count(), count + 1);
  assert.equal(
    await db.payment.count({ where: { clientRef: key + "-pay" } }),
    1,
  );
  assert.equal(
    await db.commandLog.count({ where: { id: "worker:worker:" + key } }),
    1,
  );
  console.log(
    "PASS offline sale + receipt + encrypted IndexedDB restart + reconnect twice",
  );
  const headers = { Authorization: "Bearer " + token };
  const bootstrap = await c.request.get(base + "/api/mobile/bootstrap", {
    headers,
  });
  assert.equal(bootstrap.status(), 200);
  assert(
    (await bootstrap.json()).customers.every(
      (x) =>
        x.walletBalance === null && (!x.phone || x.phone.startsWith("••••")),
    ),
  );
  const managerToken = randomUUID(),
    memberToken = randomUUID(),
    expiresAt = new Date(Date.now() + 600000);
  await db.mobileToken.create({
    data: { token: managerToken, userId: "boss", expiresAt },
  });
  await db.customerSession.create({
    data: { customerId: "m0", tokenHash: digest(memberToken), expiresAt },
  });
  const workerHeaders = headers;
  const managerHeaders = { Authorization: "Bearer " + managerToken };
  const memberHeaders = { Cookie: "gn_cust=" + memberToken };
  async function send(headers, action, body, key = randomUUID()) {
    const response = await c.request.post(
      base + "/api/v2" + (headers.Cookie ? "?member=1" : ""),
      { headers, data: { action, key, ...body } },
    );
    assert.equal(response.status(), 200, action + " failed");
    return (await response.json()).value;
  }
  async function wallet() {
    return (
      await (
        await c.request.get(base + "/api/v2?section=pay", {
          headers: workerHeaders,
        })
      ).json()
    ).slip.available;
  }
  const expense = JSON.parse(
    (
      await db.commandLog.findUniqueOrThrow({
        where: { id: "worker:worker:" + key },
      })
    ).result,
  ).value;
  const before = await wallet(),
    approval = randomUUID();
  for (let i = 0; i < 2; i++)
    await send(
      managerHeaders,
      "approve",
      {
        id: expense.id,
        version: expense.version,
        reason: "بازبینی سند آزمایشی",
      },
      approval,
    );
  assert.equal(await wallet(), before + 43000);
  const invoice = await db.invoice.create({
    data: {
      code: randomUUID(),
      totalAmount: 200000,
      itemsJson: "[]",
      session: {
        create: {
          deviceId: "d0",
          tariffId: "t",
          createdById: "worker",
          status: "ended",
          numberOfPlayers: 1,
          endedAt: new Date(),
          finalAmount: 200000,
        },
      },
    },
  });
  const input = {
    invoiceId: invoice.id,
    token: (await send(memberHeaders, "qr", { paid: 30000, promo: 0 })).token,
  };
  const quote = await send(workerHeaders, "quote", input);
  assert.equal(quote.credit, 30000);
  const settleKey = randomUUID();
  for (let i = 0; i < 2; i++)
    await send(
      workerHeaders,
      "settle",
      { ...input, hash: quote.hash, cash: 170000, paid: 30000 },
      settleKey,
    );
  assert.equal(
    await db.saleShare.count({ where: { invoice: invoice.id, member: "m0" } }),
    1,
  );
  assert.equal(
    (await db.customer.findUniqueOrThrow({ where: { id: "m0" } }))
      .walletBalance,
    60000,
  );
  const unbalanced = await db.$queryRawUnsafe(
    "SELECT entryId FROM JournalLine GROUP BY entryId HAVING SUM(amount) <> 0",
  );
  assert.deepEqual(unbalanced, []);
  console.log(
    "PASS HTTP offline expense approval, reimbursement and consented split tender replay",
  );
  console.log(
    await db.journalEntry.count(),
    "balanced journal entries after E2E",
  );
}
start()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await browser?.close();
    srv.kill();
    vite.kill();
    await db.$disconnect();
  });
