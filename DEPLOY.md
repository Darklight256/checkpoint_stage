# راهنمای استقرار (Deploy)

> این سند برای نسخه قبلی است. در شاخه نسخه دوم مهاجرت خودکار و ساخت کاربران پیش‌فرض در تولید غیرفعال است. برای آزمایش از [راهنمای محلی](docs/checkpoint-v2/README.md) استفاده کنید. برای تهیه نسخه پشتیبان از پایگاه در حال کار از API پشتیبان SQLite استفاده کنید. کپی ساده فایل ممکن است تغییرات WAL را جا بیندازد.

## راه‌اندازی نسخه قبلی با پایگاه آماده

روی هر سروری که Docker داشته باشد:

```bash
docker compose up -d --build
```

سپس مرورگر را روی `http://your-server:3030` باز کنید.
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

در شاخه حاضر، ساخت نمونه و درگاه تمرینی در تولید غیرفعال‌اند. مقدار پیش‌فرض `CHECKPOINT_V2=0` است. پیش از هر آزمایش، مسیر پایگاه مستقل و تنظیمات محیط آزمون را در راهنمای نسخه دوم بررسی کنید.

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
