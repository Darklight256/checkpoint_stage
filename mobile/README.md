# چک‌پوینت کارمند — Android app

برای آزمون محلی از [راهنمای ساخت و نصب با کابل](../docs/checkpoint-v2/README.md#آزمایش-اندروید-با-کابل-usb) و `npm run apk:local` استفاده کنید. شناسه این نسخه مستقل است و اجرای موقعیت‌یابی در آن غیرفعال است. توضیحات زیر مربوط به برنامه اصلی است.

A Capacitor app for gamenet **workers**:

- **Background GPS** — records the worker's location with a persistent
  foreground notification, **even when the app is closed**. The manager sees it
  on the web panel under **«ردیابی کارکنان»** (`/admin/tracking`).
- **Offline-first** — start/end sessions and record payments with **no internet**.
  Everything queues locally and syncs automatically when the connection returns.
- **Offline payment proof** — since the online gateway and SMS don't work offline,
  an offline payment captures a **method (نقدی / کارت‌به‌کارت)**, a **comment**, and a
  **photo of the transfer receipt**. The manager reviews it on the invoice page.

It talks to the existing backend at **https://chkpnt.ir** (`/api/mobile/*`).

---

## Build the APK (on a machine with Android Studio + Node 18+)

```bash
cd mobile
npm install
npm run build                 # builds the web UI into dist/
npx cap add android           # creates the native android/ project (first time only)
npm run sync                  # vite build + cap sync android
npx cap open android          # opens Android Studio → Build > Generate Signed Bundle/APK
```

> The API base URL is `https://chkpnt.ir` in `src/api.ts` — change it if you move domains.

---

## Required Android setup (one-time, in the generated `android/` project)

### 1. Permissions — `android/app/src/main/AndroidManifest.xml`
Add inside `<manifest>`:
```xml
<uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />
<uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
<uses-permission android:name="android.permission.ACCESS_BACKGROUND_LOCATION" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE_LOCATION" />
<uses-permission android:name="android.permission.INTERNET" />
<uses-permission android:name="android.permission.CAMERA" />
```
And inside `<application>` (the background-geolocation foreground service):
```xml
<service
  android:name="com.equimaps.capacitor_background_geolocation.BackgroundGeolocationService"
  android:foregroundServiceType="location"
  android:enabled="true"
  android:exported="true" />
```

### 2. Background-location permission flow
Android 11+ grants "Allow all the time" only from a second prompt. After the app
asks for location, tell the worker to open **Settings → Permissions → Location →
Allow all the time**, and exempt the app from **battery optimization** (Doze).
Some OEMs (Xiaomi/MIUI, Huawei, Oppo, Samsung) need the app **«locked» / autostart-enabled**
in their battery manager, or the OS kills background services.

> **`useLegacyBridge` is mandatory.** `capacitor.config.ts` sets
> `android: { useLegacyBridge: true }`. Without it, `@capacitor-community/background-geolocation`
> **halts location updates ~5 minutes after the app is backgrounded** (screen lock /
> swipe-away), breaking the "tracks even when the app is closed" promise above. Keep this
> set. See the plugin README (Android section) and
> https://github.com/capacitor-community/background-geolocation/issues/89.

### 3. Camera
Capacitor Camera adds its own provider; if you hit a FileProvider error, follow the
[Capacitor Camera Android docs](https://capacitorjs.com/docs/apis/camera).

---

## How offline sync works
- **Locations** are buffered in local storage (`q_loc`) and POSTed in batches to
  `/api/mobile/locations` whenever online (and every 30s).
- **Actions** (`session_start`, `session_end` + payment) are buffered in `q_act`,
  each with a client-generated `clientRef`, and POSTed to `/api/mobile/sync`.
  The server is **idempotent** on `clientRef`, so re-sending the queue never
  double-creates sessions or payments.

## Notes / limitations
- The web preview can't fully exercise background location — test on a real device.
- Pricing is computed authoritatively on the **server** when a session is ended
  (the worker just records the amount they actually collected).
