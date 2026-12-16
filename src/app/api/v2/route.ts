import { getCurrentUser } from "@/lib/auth";
import { resolveMobileUser } from "@/lib/mobile-auth";
import { getCurrentCustomer } from "@/lib/customer-auth";
import { readJsonCapped } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import {
  command,
  Fault,
  str,
  enabled,
  check,
  json,
  Input,
} from "@/lib/v2/core";
import { execute, view } from "@/lib/v2/service";
export const dynamic = "force-dynamic";
const reply = (body: unknown, status = 200) =>
  new Response(json(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "private, no-store",
    },
  });
async function handle(req: Request) {
  try {
    check(enabled(), "امکانات نسخه دوم فعال نیست", 404);
    const url = new URL(req.url),
      mobile = req.headers.has("authorization");
    const actor = mobile
      ? await resolveMobileUser(req)
      : url.searchParams.has("member")
        ? await getCurrentCustomer().then(
            (c) => c && { id: c.id, role: "customer" },
          )
        : await getCurrentUser();
    check(actor, "ورود لازم است", 401);
    if (req.method === "GET") {
      const id = url.searchParams.get("receipt");
      if (id) {
        const image = await prisma.evidence.findFirst({
          where: {
            id,
            ...(actor.role === "manager" ? {} : { owner: actor.id }),
          },
        });
        check(
          image && ["worker", "manager"].includes(actor.role),
          "دسترسی ندارید",
          403,
        );
        return new Response(new Uint8Array(image.bytes), {
          headers: {
            "Content-Type": "image/jpeg",
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
          },
        });
      }
      return reply(
        await view(prisma, actor, Object.fromEntries(url.searchParams)),
      );
    }
    check(
      req.headers.get("content-type")?.startsWith("application/json") &&
        (mobile ||
          !req.headers.get("origin") ||
          new URL(req.headers.get("origin")!).host === req.headers.get("host")),
      "مبدأ نامعتبر",
      403,
    );
    const body = await readJsonCapped<Input>(req, 3 * 1024 * 1024);
    check(
      body.ok && body.data && typeof body.data === "object",
      "بدنه نامعتبر یا بیش از حد بزرگ",
    );
    const { action, key, ...p } = body.data;
    return reply(
      await command(actor, str(key), str(action, 50), p, (tx) =>
        execute(tx, actor, str(action), p),
      ),
    );
  } catch (e) {
    const f =
      e instanceof Fault ? e : new Fault("خطای پردازش، دوباره تلاش کنید", 500);
    return reply(
      { ok: false, error: f.message, fields: { [f.field]: f.message } },
      f.status,
    );
  }
}
export { handle as GET, handle as POST };
