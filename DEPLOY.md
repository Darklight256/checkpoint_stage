# راهنمای استقرار (Deploy)

## ⚡ شروع سریع (یک خط)

روی هر سروری که Docker داشته باشد:

```bash
docker compose up -d --build
```

سپس مرورگر را روی `http://your-server:3030` باز کنید.
- نام کاربری پیش‌فرض: `admin`
- رمز پیش‌فرض: `1234`

**حتماً بعد از اولین ورود، رمز ادمین را تغییر دهید.**

---

## 🐳 Docker Compose (توصیه شده)

پیکربندی فعلی:
- **پورت میزبان:** `3030` → داخل کانتینر `3000`
- **دیتابیس SQLite** در volume به نام `gamenet-data` (پایدار)
- **Health check** هر ۳۰ ثانیه
- **Restart policy:** `unless-stopped` (بعد از ریبوت سرور به‌خود start می‌شود)
- **مصرف منابع:** ~۶۰MB RAM، CPU ناچیز

### دستورات کاربردی

```bash
docker compose up -d --build       # ساخت و اجرا
docker compose logs -f             # مشاهده لاگ زنده
docker compose ps                  # وضعیت
docker compose restart             # ریستارت
docker compose down                # توقف (داده‌ها باقی می‌مانند)
docker compose down -v             # توقف + پاک کردن دیتابیس
```

### بکاپ دیتابیس

```bash
# بکاپ گرفتن
docker run --rm -v checkpoint_gamenet-data:/data -v $(pwd):/backup alpine \
  cp /data/dev.db /backup/gamenet-$(date +%Y%m%d).db

# بازگرداندن
docker run --rm -v checkpoint_gamenet-data:/data -v $(pwd):/backup alpine \
  cp /backup/gamenet-20260504.db /data/dev.db
```

پیشنهاد: یک cron روزانه روی سرور برای بکاپ خودکار:

```bash
# /etc/cron.daily/gamenet-backup
0 3 * * * /usr/bin/docker run --rm \
  -v checkpoint_gamenet-data:/data \
  -v /backups/gamenet:/backup \
  alpine sh -c 'cp /data/dev.db /backup/gamenet-$(date +\%Y\%m\%d).db && find /backup -name "gamenet-*.db" -mtime +30 -delete'
```

---

## 🔧 تنظیمات محیطی

### داده‌های نمونهٔ staging

در مخزن `checkpoint_stage`، مقدار `SEED_DEMO_DATA=1` در Dockerfile و Compose فعال است.
پس از استقرار نسخهٔ جدید، اسکریپت `scripts/seed-demo.cjs` هنگام راه‌اندازی کانتینر،
۶ دستگاه (از جمله VIP)، ۳ پلتفرم، ۶ بازی و اتصال آن‌ها به دستگاه‌ها، ۲ تعرفه،
۴ آیتم بوفه و ۳ مشتری بدون شماره تلفن واقعی را ایجاد می‌کند.

شناسه‌ها ثابت‌اند؛ اجرای مجدد موارد تکراری نمی‌سازد و نام، وضعیت، موجودی و سایر
ویرایش‌های موارد موجود را تغییر نمی‌دهد. حساب‌های کاربری، پرداخت‌ها و فاکتورها ساخته
یا تغییر داده نمی‌شوند. تنظیم رزرو آنلاین فقط وقتی قبلاً ذخیره نشده باشد فعال می‌شود؛
دستگاه‌های نمونه درصد بیعانه را از تنظیم عمومی رزرو می‌گیرند. مقدار صفرِ داده‌های نمونهٔ
نسخهٔ قبلی نیز در اولین راه‌اندازی نسخهٔ جدید یک‌بار به حالت پیش‌فرض تبدیل می‌شود؛
درصدهای سفارشی دستگاه‌ها و انتخاب‌های بعدی مدیر حفظ می‌شوند. ورود مشتری در production
همچنان نیازمند تنظیم پیامک است.

در این مخزن staging، درگاه آزمایشی رزرو با `ALLOW_MOCK_GATEWAY=1` فعال است تا
بیعانهٔ محاسبه‌شده در مسیر رزرو قابل پرداخت آزمایشی باشد؛ هیچ پول واقعی جابه‌جا نمی‌شود.

برای توقف ساخت دادهٔ نمونه در راه‌اندازی‌های بعدی، متغیر محیطی `SEED_DEMO_DATA=0` را
در سرویس میزبانی یا Compose تنظیم کنید؛ داده‌های ساخته‌شده با این کار حذف نمی‌شوند.

اجرای دستی: `SEED_DEMO_DATA=1 node scripts/seed-demo.cjs` (با `DATABASE_URL` صحیح).
بررسی با دیتابیس موقت: `node scripts/verify-demo-seed.cjs`.

در `docker-compose.yml`:

| متغیر | پیش‌فرض | توضیح |
|---|---|---|
| `SHOP_NAME` | `گیم نت چک‌پوینت` | نام نمایش داده‌شده در پنل و فاکتور |
| `DEFAULT_OPERATOR_PASSWORD` | `1234` | رمز ادمین در seed اولیه (فقط بار اول) |
| `SEED_ON_BOOT` | `1` | seed خودکار. بعد از اولین اجرا می‌توانید `0` کنید |
| `TZ` | `Asia/Tehran` | timezone |
| `DATABASE_URL` | `file:/data/dev.db` | برای SaaS این را به Postgres تغییر دهید |
| `ALLOW_MOCK_GATEWAY` | — | با مقدار `1` درگاه آزمایشی بیعانه‌ی رزرو در پروداکشن فعال می‌شود |

**رزرو آنلاین:** فعلاً فقط درگاه آزمایشی (mock) پیاده‌سازی شده که هیچ پولی جابه‌جا نمی‌کند. این درگاه در پروداکشن (`NODE_ENV=production`) فقط با `ALLOW_MOCK_GATEWAY=1` کار می‌کند؛ بدون آن، رزروهایی که بیعانه دارند پیام «درگاه پرداخت پیکربندی نشده است» می‌گیرند (رزروهای بدون بیعانه کار می‌کنند). seed پایگاه داده فقط برای محیط توسعه است؛ در پروداکشن دسته‌بندی‌ها، بازی‌ها و اتصال دستگاه‌ها را از مسیر `/admin/games` تعریف کنید و سپس رزرو آنلاین را در تنظیمات روشن کنید.

---

## 🌐 پشت Nginx + HTTPS (پروداکشن واقعی)

پیشنهاد: nginx را reverse proxy قرار دهید تا SSL و دامنه داشته باشید.

```nginx
# /etc/nginx/sites-available/gamenet
server {
    server_name gamenet.example.com;
    listen 80;

    location / {
        proxy_pass http://localhost:3030;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }
}
```

سپس Let's Encrypt:
```bash
sudo certbot --nginx -d gamenet.example.com
```

---

## 🚀 تبدیل به SaaS با PostgreSQL

برای میزبانی چند گیم‌نت روی یک سرور، PostgreSQL پیشنهاد می‌شود:

### ۱. تغییر provider در `prisma/schema.prisma`:

```prisma
datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}
```

### ۲. اضافه کردن Postgres به `docker-compose.yml`:

```yaml
services:
  app:
    # ...
    environment:
      - DATABASE_URL=postgresql://gamenet:CHANGE_ME@db:5432/gamenet
    depends_on:
      - db

  db:
    image: postgres:16-alpine
    restart: unless-stopped
    environment:
      - POSTGRES_USER=gamenet
      - POSTGRES_PASSWORD=CHANGE_ME
      - POSTGRES_DB=gamenet
    volumes:
      - pg-data:/var/lib/postgresql/data

volumes:
  pg-data:
```

### ۳. Re-build:

```bash
docker compose down -v
docker compose up -d --build
```

---

## ☁️ گزینه‌های میزبانی

### پیشنهاد ۱ — Liara (ایران)
- پشتیبانی Docker، PostgreSQL، DiskVolume
- مناسب برای کاربران ایرانی
- `liara deploy` با Dockerfile موجود

### پیشنهاد ۲ — VPS (DigitalOcean / Hetzner / ArvanCloud)
- یک Droplet $4 کافی است (1GB RAM)
- نصب docker، clone پروژه، `docker compose up -d`
- خیلی ساده و تحت کنترل کامل خودتان

### پیشنهاد ۳ — On-Premise (روی کامپیوتر خود گیم‌نت)
- Mac mini یا Mini-PC با Docker Desktop
- بدون نیاز به اینترنت برای کار اصلی
- بکاپ روی USB یا cloud

---

## 🔄 بروزرسانی (Update)

```bash
git pull               # یا فایل‌های جدید را کپی کنید
docker compose up -d --build
# دیتابیس خودکار با schema جدید sync می‌شود (Prisma db push)
```

---

## 🩺 عیب‌یابی

**کانتینر بالا نمی‌آید؟**
```bash
docker compose logs --tail=100
```

**دیتابیس قفل شده؟**
```bash
docker compose restart
```

**می‌خوام دیتابیس رو از اول بسازم:**
```bash
docker compose down -v
docker compose up -d --build
```

**می‌خوام seed اولیه دوباره اجرا نشود:**
در `docker-compose.yml`، `SEED_ON_BOOT=0` کنید.

---

## ✅ چک‌لیست استقرار

- [ ] Docker و Docker Compose نصب باشد
- [ ] `docker compose up -d --build` بدون خطا اجرا شود
- [ ] `curl http://localhost:3030/login` کد ۲۰۰ برگرداند
- [ ] رمز پیش‌فرض ادمین تغییر داده شده
- [ ] کلید Kavenegar در تنظیمات وارد شده
- [ ] تعرفه‌ها و دستگاه‌ها متناسب با گیم‌نت پیکربندی شده
- [ ] بکاپ روزانه دیتابیس راه‌اندازی شده
- [ ] (اختیاری) دامنه و SSL پشت nginx
- [ ] (اختیاری) PostgreSQL برای SaaS
