import { login, ensureSeedUser } from "@/actions/auth";
import { getCurrentUser, roleHomePath } from "@/lib/auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import { Logo } from "@/components/Logo";

export default async function LoginPage(props: {
  searchParams: Promise<{ error?: string }>;
}) {
  await ensureSeedUser();
  const user = await getCurrentUser();
  if (user) redirect(roleHomePath(user.role));

  const { error } = await props.searchParams;

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-br from-bg via-bg to-brand/10">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="flex justify-center mb-4">
            <Logo size={72} />
          </div>
          <h1 className="text-2xl font-bold">گیم‌نت چک‌پوینت</h1>
          <p className="text-fg-muted text-sm mt-1">پنل مدیریت و حسابداری</p>
        </div>

        <form
          className="card p-6 space-y-4"
          action={async (fd: FormData) => {
            "use server";
            const r = await login(fd);
            if (r?.error) {
              redirect(`/login?error=${encodeURIComponent(r.error)}`);
            }
          }}
        >
          <div>
            <label className="label">نام کاربری</label>
            <input
              type="text"
              name="username"
              className="input text-left dir-ltr"
              autoFocus
              required
              autoComplete="username"
            />
          </div>

          <div>
            <label className="label">رمز عبور</label>
            <input
              type="password"
              name="password"
              className="input text-left dir-ltr"
              required
              autoComplete="current-password"
            />
          </div>

          {error && (
            <div className="bg-danger/10 text-danger rounded-xl px-3 py-2 text-sm">
              {error}
            </div>
          )}

          <button type="submit" className="btn-primary w-full">
            ورود
          </button>
        </form>

        <div className="text-center mt-4">
          <Link href="/" className="text-sm text-fg-muted hover:text-brand">
            ← بازگشت به صفحه اصلی
          </Link>
        </div>
      </div>
    </div>
  );
}
