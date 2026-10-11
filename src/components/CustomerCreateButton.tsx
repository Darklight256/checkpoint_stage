"use client";

import { useState, useTransition } from "react";
import { Modal } from "./Modal";
import { createCustomer } from "@/actions/customers";
import { useRouter } from "next/navigation";

export function CustomerCreateButton() {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const router = useRouter();

  function submit() {
    start(async () => {
      await createCustomer({
        fullName: name.trim(),
        phone: phone.trim() || undefined,
        tags,
        notes: notes || undefined,
      });
      setOpen(false);
      setName("");
      setPhone("");
      setTags([]);
      setNotes("");
      router.refresh();
    });
  }

  function toggleTag(t: string) {
    setTags(tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t]);
  }

  return (
    <>
      <button onClick={() => setOpen(true)} className="btn-primary">
        + مشتری جدید
      </button>
      {open && (
        <Modal open onClose={() => setOpen(false)} title="افزودن مشتری" size="md">
          <div className="space-y-3">
            <div>
              <label className="label">نام و نام خانوادگی</label>
              <input
                className="input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoFocus
              />
            </div>
            <div>
              <label className="label">شماره موبایل</label>
              <input
                className="input dir-ltr text-left"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="09..."
              />
            </div>
            <div>
              <label className="label">برچسب‌ها</label>
              <div className="flex flex-wrap gap-2">
                {["VIP", "وفادار", "بدهکار", "تازه‌وارد"].map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => toggleTag(t)}
                    className={`badge ${tags.includes(t) ? "bg-brand/20 text-brand" : "bg-bg-subtle text-fg-muted"} cursor-pointer`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="label">یادداشت</label>
              <textarea
                className="textarea"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>

            <div className="flex gap-2 pt-2">
              <button className="btn-secondary flex-1" onClick={() => setOpen(false)}>
                انصراف
              </button>
              <button
                className="btn-primary flex-[2]"
                onClick={submit}
                disabled={!name.trim() || pending}
              >
                {pending ? "در حال ثبت..." : "ثبت"}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
