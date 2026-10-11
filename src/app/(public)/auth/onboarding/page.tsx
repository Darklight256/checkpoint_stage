import { redirect } from "next/navigation";
import { getSignupCookie, safeNext } from "@/lib/customer-auth";
import { peekSignupTicket } from "@/lib/otp";
import { ProfileForm } from "@/components/account/ProfileForm";

export const dynamic = "force-dynamic";

export default async function OnboardingPage(props: { searchParams: Promise<{ next?: string | string[] }> }) {
  const sp = await props.searchParams;
  const next = safeNext(sp.next);
  // Read-only check; completeSignup consumes the ticket atomically.
  const token = await getSignupCookie();
  const phone = token ? await peekSignupTicket(token) : null;
  if (!phone) redirect("/auth" + (next ? "?next=" + encodeURIComponent(next) : ""));

  return (
    <div className="max-w-md mx-auto px-4 py-10 sm:py-16">
      <div className="card p-6 sm:p-8 animate-slide_up">
        <div className="text-center mb-6">
          <div className="text-4xl mb-2">👋</div>
          <h1 className="text-2xl font-bold">تکمیل اطلاعات</h1>
          <p className="text-fg-muted text-sm mt-1">خوش آمدید! برای ساخت حساب، نام خود را وارد کنید.</p>
        </div>
        <ProfileForm
          mode="signup"
          phone={phone}
          next={next}
          defaults={{ fullName: "", birthDate: "", gender: "", email: "" }}
        />
      </div>
    </div>
  );
}
