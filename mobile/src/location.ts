import { registerPlugin, Capacitor } from "@capacitor/core";
import { Device } from "@capacitor/device";
import { LocalNotifications } from "@capacitor/local-notifications";
import { store } from "./store";

// @capacitor-community/background-geolocation — keeps emitting locations with a
// persistent foreground notification, even when the app is backgrounded/closed.
interface BackgroundGeolocationPlugin {
  addWatcher(
    options: {
      backgroundMessage?: string;
      backgroundTitle?: string;
      requestPermissions?: boolean;
      stale?: boolean;
      distanceFilter?: number;
    },
    callback: (location: any | undefined, error: any | undefined) => void,
  ): Promise<string>;
  removeWatcher(options: { id: string }): Promise<void>;
}

const BackgroundGeolocation = registerPlugin<BackgroundGeolocationPlugin>("BackgroundGeolocation");

let watcherId: string | null = null;

// Android 13+ (API 33+) requires the POST_NOTIFICATIONS runtime permission for the
// persistent foreground-service notification. Without it the notification is
// suppressed and OEM battery managers are far more likely to kill the service.
async function ensureNotificationPermission(): Promise<void> {
  if (Capacitor.getPlatform() !== "android") return;
  try {
    const s = await LocalNotifications.checkPermissions();
    if (s.display !== "granted") await LocalNotifications.requestPermissions();
  } catch {
    /* older Android or plugin unavailable — notification permission is implicit */
  }
}

// Called with true when location is denied / not "always", false once it's flowing.
let onAuth: ((denied: boolean) => void) | null = null;
export function setAuthHandler(fn: (denied: boolean) => void) { onAuth = fn; }

export async function startTracking(onChange?: () => void): Promise<void> {
  if (watcherId) return;
  await ensureNotificationPermission();
  watcherId = await BackgroundGeolocation.addWatcher(
    {
      backgroundTitle: "چک‌پوینت کارمند",
      backgroundMessage: "موقعیت شما در حال ثبت است",
      requestPermissions: true,
      stale: false,
      distanceFilter: 25, // metres between fixes
    },
    async (location, error) => {
      if (error) {
        // NOT_AUTHORIZED → the worker hasn't granted location (or only "while using").
        console.warn("location error", error);
        if (error.code === "NOT_AUTHORIZED") onAuth?.(true);
        return;
      }
      onAuth?.(false); // a fix arrived → permission is good
      if (!location) return;
      let battery: number | undefined;
      try {
        const info = await Device.getBatteryInfo();
        if (info.batteryLevel != null) battery = Math.round(info.batteryLevel * 100);
      } catch { /* ignore */ }

      await store.pushLocation({
        lat: location.latitude,
        lng: location.longitude,
        accuracy: location.accuracy,
        speed: location.speed ?? undefined,
        isMock: Boolean((location as any).simulated),
        battery,
        recordedAt: new Date(location.time ?? Date.now()).toISOString(),
      });
      onChange?.();
    },
  );
}

export async function stopTracking(): Promise<void> {
  if (!watcherId) return;
  await BackgroundGeolocation.removeWatcher({ id: watcherId });
  watcherId = null;
}

export function isTracking(): boolean {
  return watcherId != null;
}
