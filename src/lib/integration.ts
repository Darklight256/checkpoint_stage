// The isolated environment must never call a live SMS, terminal or bank adapter.
// Keep established deployments on their existing provider settings when v2 is off.
export function providerFetch(...args: Parameters<typeof fetch>) {
  if (
    process.env.CHECKPOINT_SANDBOX === "1" ||
    (process.env.CHECKPOINT_V2 === "1" &&
      process.env.CHECKPOINT_LIVE_PROVIDERS !== "1")
  )
    throw new Error("ارتباط بیرونی در محیط آزمایش غیرفعال است");
  return fetch(...args);
}
