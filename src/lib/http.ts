// Reads a JSON request body with a hard size cap, streaming so an oversized
// (or spoofed Content-Length) body can't exhaust memory before we reject it.

export type CappedRead<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; error: string };

async function readCappedText(req: Request, maxBytes: number): Promise<string | null> {
  // Fast reject on an honest Content-Length before reading anything.
  const len = req.headers.get("content-length");
  if (len && Number(len) > maxBytes) return null;

  if (!req.body) {
    const t = await req.text();
    return Buffer.byteLength(t, "utf8") > maxBytes ? null : t;
  }

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function readJsonCapped<T = unknown>(req: Request, maxBytes: number): Promise<CappedRead<T>> {
  let text: string | null;
  try {
    text = await readCappedText(req, maxBytes);
  } catch {
    return { ok: false, status: 400, error: "bad_body" };
  }
  if (text == null) return { ok: false, status: 413, error: "payload_too_large" };
  try {
    return { ok: true, data: JSON.parse(text) as T };
  } catch {
    return { ok: false, status: 400, error: "bad_json" };
  }
}
