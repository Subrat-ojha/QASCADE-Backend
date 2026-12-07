"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ArrowLeft, LockKeyhole } from "lucide-react";
import { authClient } from "@/lib/auth/client";
import { Button } from "@/app/qascade/components/ui/Button";
import { AiIcon } from "@/app/qascade/components/ui/AiIcon";

export default function ResetPasswordCard() {
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password !== confirm) {
      setError("The passwords do not match.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { error: resetError } = await authClient.resetPassword({ newPassword: password, token });
      if (resetError) setError(resetError.message ?? "This reset link is invalid or expired.");
      else window.location.assign("/auth/sign-in?reset=1");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not reset the password.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="w-full max-w-md">
      <div className="mb-5 flex items-center gap-3">
        <span className="flex size-10 items-center justify-center rounded-xl bg-brand-600 text-snow"><AiIcon className="size-6" /></span>
        <div><div className="text-[15px] font-semibold tracking-[0.08em] text-ink-900">QASCADE</div><div className="text-[11px] text-ink-500">Browser testing workspace · private beta</div></div>
      </div>
      <div className="card p-6">
        <h1 className="text-xl font-semibold tracking-tight text-ink-900">Choose a new password</h1>
        {!token ? (
          <p className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">This reset link is missing its token. Request a new link from the sign-in page.</p>
        ) : (
          <form className="mt-5 space-y-3" onSubmit={submit}>
            <label className="block">
              <span className="label">New password</span>
              <div className="relative mt-1">
                <LockKeyhole className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-400" />
                <input className="input pl-8" type="password" autoComplete="new-password" minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} required />
              </div>
            </label>
            <label className="block">
              <span className="label">Confirm new password</span>
              <div className="relative mt-1">
                <LockKeyhole className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-400" />
                <input className="input pl-8" type="password" autoComplete="new-password" minLength={8} value={confirm} onChange={(event) => setConfirm(event.target.value)} required />
              </div>
            </label>
            {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
            <Button type="submit" variant="primary" size="md" className="w-full" loading={busy} disabled={busy}>Update password</Button>
          </form>
        )}
        <Link href="/auth/forgot-password" className="mt-5 inline-flex items-center gap-1 text-xs text-brand-700 hover:underline"><ArrowLeft className="size-3.5" />Request a new link</Link>
      </div>
    </div>
  );
}
