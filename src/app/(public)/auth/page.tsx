import Link from "next/link";
import { redirect } from "next/navigation";
import { getSettings } from "@/lib/settings";
import { getCurrentCustomer, customerAuthAvailable, safeNext } from "@/lib/customer-auth";
import { toPersianDigits } from "@/lib/format";
import { Logo } from "@/components/Logo";
import { AuthForm } from "@/components/account/AuthForm";

export const dynamic = "force-dynamic";

export default async function AuthPage(props: { searchParams: Promise<{ next?: string | string[] }> }) {
  const sp = await props.searchParams;
  const next = safeNext(sp.next);
  if (await getCurrentCustomer()) redirect(next ?? "/account");
  const settings = await getSettings();
  const available = customerAuthAvailable(settings);

  return (
    <div className="max-w-md mx-auto px-4 py-10 sm:py-16">
      <div className="card p-6 sm:p-8 animate-slide_up">
        <div className="text-center mb-6">
          <div className="flex justify-center mb-4">
            <Logo size={56} />
          </div>
          <h1 className="text-2xl font-bold">ورود / ثبت‌نام</h1>
          <p className="text-fg-muted text-sm mt-1">
            {available
              ? "با شماره موبایل وارد شوید؛ اگر حساب نداشته باشید، همین‌جا ساخته می‌شود."
              : "ورود مشتریان به‌زودی فعال می‌شود"}
          </p>
        </div>
        {available ? (
          <AuthForm next={next} />
        ) : (
          <p className="text-sm text-fg-muted text-center">
            تا آن زمان برای رزرو با شماره{" "}
            <a href={`tel:${settings.shopPhone}`} className="text-brand dir-ltr inline-block">{toPersianDigits(settings.shopPhone)}</a>{" "}
            تماس بگیرید.
          </p>
        )}
      </div>
      <div className="text-center mt-4">
        <Link href="/" className="text-sm text-fg-muted hover:text-brand">← صفحه اصلی</Link>
      </div>
    </div>
  );
}
