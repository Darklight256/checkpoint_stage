"use client";

import { useState, useTransition } from "react";
import { Modal } from "../Modal";
import { createUser, setUserActive, changePassword, updateUser, deleteUser } from "@/actions/admin";
import { useRouter } from "next/navigation";

interface User {
  id: string;
  fullName: string;
  username: string;
  role: string;
  active: boolean;
  createdAt: Date;
}

type Role = "operator" | "manager" | "worker";

const ROLE_LABELS: Record<string, string> = {
  manager: "مدیر",
  operator: "اپراتور",
  worker: "کارمند گیم‌نت",
};

function translateUserError(e: unknown): string {
  const m = e instanceof Error ? e.message : "خطا";
  const map: Record<string, string> = {
    USERNAME_TAKEN: "این نام کاربری قبلاً استفاده شده است",
    LAST_MANAGER: "حداقل یک مدیرِ فعال باید باقی بماند؛ این عملیات انجام نشد",
    CANNOT_DELETE_SELF: "نمی‌توانید حساب کاربری خودتان را حذف کنید",
    USER_HAS_HISTORY: "این کاربر سابقه‌ی فعالیت (سشن/پرداخت) دارد و قابل حذف نیست. به‌جای حذف، آن را غیرفعال کنید.",
    USER_NOT_FOUND: "کاربر یافت نشد",
    PASSWORD_TOO_SHORT: "رمز عبور باید حداقل ۴ کاراکتر باشد",
    FORBIDDEN: "دسترسی غیرمجاز",
  };
  return map[m] ?? m;
}

export function UserManager({ users, currentUserId }: { users: User[]; currentUserId: string }) {
  const [openNew, setOpenNew] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);
  const [pwUser, setPwUser] = useState<User | null>(null);
  const router = useRouter();
  const refresh = () => router.refresh();

  return (
    <>
      <div className="flex justify-end">
        <button onClick={() => setOpenNew(true)} className="btn-primary">+ کاربر جدید</button>
      </div>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-bg-subtle text-fg-muted">
              <tr>
                <th className="text-right p-3 font-medium">نام</th>
                <th className="text-right p-3 font-medium">نام کاربری</th>
                <th className="text-right p-3 font-medium">نقش</th>
                <th className="text-right p-3 font-medium">وضعیت</th>
                <th className="text-right p-3 font-medium">عملیات</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const isSelf = u.id === currentUserId;
                return (
                  <tr key={u.id} className="border-t border-border">
                    <td className="p-3 font-medium">
                      {u.fullName}
                      {isSelf && <span className="badge-muted text-[10px] mr-2">شما</span>}
                    </td>
                    <td className="p-3 dir-ltr text-right font-mono text-xs">{u.username}</td>
                    <td className="p-3">
                      <span className={u.role === "manager" ? "badge-info" : u.role === "worker" ? "badge-warning" : "badge-muted"}>
                        {ROLE_LABELS[u.role] ?? u.role}
                      </span>
                    </td>
                    <td className="p-3">
                      <ToggleActive user={u} />
                    </td>
                    <td className="p-3">
                      <div className="flex flex-wrap gap-1.5">
                        <button onClick={() => setEditing(u)} className="btn-secondary text-xs">ویرایش</button>
                        <button onClick={() => setPwUser(u)} className="btn-secondary text-xs">رمز</button>
                        {!isSelf && <DeleteButton user={u} onDone={refresh} />}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {openNew && <NewUserForm onClose={() => setOpenNew(false)} onSaved={() => { setOpenNew(false); refresh(); }} />}
      {editing && <EditUserForm user={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); refresh(); }} />}
      {pwUser && <PasswordForm user={pwUser} onClose={() => setPwUser(null)} onSaved={() => { setPwUser(null); refresh(); }} />}
    </>
  );
}

function ToggleActive({ user }: { user: User }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  function toggle() {
    start(async () => {
      try {
        await setUserActive(user.id, !user.active);
        router.refresh();
      } catch (e) {
        alert(translateUserError(e));
      }
    });
  }
  return (
    <button
      onClick={toggle}
      disabled={pending}
      className={user.active ? "badge-success cursor-pointer" : "badge-danger cursor-pointer"}
    >
      {user.active ? "فعال" : "غیرفعال"}
    </button>
  );
}

function DeleteButton({ user, onDone }: { user: User; onDone: () => void }) {
  const [pending, start] = useTransition();
  function handle() {
    if (!confirm(`کاربر «${user.fullName}» حذف شود؟`)) return;
    start(async () => {
      try {
        await deleteUser(user.id);
        onDone();
      } catch (e) {
        alert(translateUserError(e));
      }
    });
  }
  return (
    <button onClick={handle} disabled={pending} className="btn-danger text-xs">
      {pending ? "..." : "حذف"}
    </button>
  );
}

function NewUserForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [pending, start] = useTransition();
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("worker");

  function submit() {
    start(async () => {
      try {
        await createUser({ fullName, username, password, role });
        onSaved();
      } catch (e) {
        alert(translateUserError(e));
      }
    });
  }

  return (
    <Modal open onClose={onClose} title="کاربر جدید" size="md">
      <div className="space-y-3">
        <div>
          <label className="label">نام و نام خانوادگی</label>
          <input className="input" value={fullName} onChange={(e) => setFullName(e.target.value)} />
        </div>
        <div>
          <label className="label">نام کاربری</label>
          <input className="input dir-ltr text-left" value={username} onChange={(e) => setUsername(e.target.value)} />
        </div>
        <div>
          <label className="label">رمز عبور</label>
          <input type="password" className="input dir-ltr text-left" value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <RoleSelect role={role} setRole={setRole} />
        <div className="flex gap-2 pt-2">
          <button onClick={onClose} className="btn-secondary flex-1">انصراف</button>
          <button onClick={submit} disabled={pending || !fullName || !username || !password} className="btn-primary flex-[2]">
            {pending ? "..." : "ثبت"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function EditUserForm({ user, onClose, onSaved }: { user: User; onClose: () => void; onSaved: () => void }) {
  const [pending, start] = useTransition();
  const [fullName, setFullName] = useState(user.fullName);
  const [role, setRole] = useState<Role>(user.role as Role);

  function submit() {
    start(async () => {
      try {
        await updateUser(user.id, { fullName, role });
        onSaved();
      } catch (e) {
        alert(translateUserError(e));
      }
    });
  }

  return (
    <Modal open onClose={onClose} title={`ویرایش ${user.fullName}`} size="md">
      <div className="space-y-3">
        <div>
          <label className="label">نام و نام خانوادگی</label>
          <input className="input" value={fullName} onChange={(e) => setFullName(e.target.value)} />
        </div>
        <div>
          <label className="label">نام کاربری</label>
          <input className="input dir-ltr text-left bg-bg-subtle" value={user.username} disabled />
          <p className="text-xs text-fg-subtle mt-1">نام کاربری قابل تغییر نیست.</p>
        </div>
        <RoleSelect role={role} setRole={setRole} />
        <div className="flex gap-2 pt-2">
          <button onClick={onClose} className="btn-secondary flex-1">انصراف</button>
          <button onClick={submit} disabled={pending || !fullName.trim()} className="btn-primary flex-[2]">
            {pending ? "..." : "ذخیره"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function RoleSelect({ role, setRole }: { role: Role; setRole: (r: Role) => void }) {
  return (
    <div>
      <label className="label">نقش</label>
      <select className="select" value={role} onChange={(e) => setRole(e.target.value as Role)}>
        <option value="worker">کارمند گیم‌نت (پنل ساده)</option>
        <option value="operator">اپراتور (پنل کامل)</option>
        <option value="manager">مدیر</option>
      </select>
      <p className="text-xs text-fg-subtle">
        «کارمند گیم‌نت» فقط پنل ساده و موبایلی برای ثبت سشن و دریافت وجه را می‌بیند.
      </p>
    </div>
  );
}

function PasswordForm({ user, onClose, onSaved }: { user: User; onClose: () => void; onSaved: () => void }) {
  const [pending, start] = useTransition();
  const [password, setPassword] = useState("");

  function submit() {
    start(async () => {
      try {
        await changePassword(user.id, password);
        onSaved();
      } catch (e) {
        alert(translateUserError(e));
      }
    });
  }

  return (
    <Modal open onClose={onClose} title={`تغییر رمز ${user.fullName}`} size="sm">
      <div className="space-y-3">
        <input
          type="password"
          className="input dir-ltr text-left"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="رمز جدید"
          autoFocus
        />
        <div className="flex gap-2">
          <button onClick={onClose} className="btn-secondary flex-1">انصراف</button>
          <button onClick={submit} disabled={pending || !password} className="btn-primary flex-1">
            {pending ? "..." : "تغییر رمز"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
