"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ArrowLeft, Mail } from "lucide-react";
import { authClient } from "@/lib/auth/client";
import { Button } from "@/app/qascade/components/ui/Button";
import { AiIcon } from "@/app/qascade/components/ui/AiIcon";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { error: resetError } = await authClient.requestPasswordReset({
        email: email.trim(),
        redirectTo: `${window.location.origin}/auth/reset-password`,
      });
      if (resetError) setError(resetError.message ?? "Could not request a reset email.");
      else setSent(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not request a reset email.");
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
        <h1 className="text-xl font-semibold tracking-tight text-ink-900">Reset your password</h1>
        <p className="mt-1 text-xs leading-relaxed text-ink-500">Enter the email on your account. If it exists, Neon Auth sends a reset link.</p>
        {sent ? (
          <div className="mt-5 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-3 text-xs text-emerald-800">
            If that address has an account, a reset email is on its way. Check the inbox and spam folder.
          </div>
        ) : (
          <form className="mt-5 space-y-3" onSubmit={submit}>
            <label className="block">
              <span className="label">Email</span>
              <div className="relative mt-1">
                <Mail className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-400" />
                <input className="input pl-8" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
              </div>
            </label>
            {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
            <Button type="submit" variant="primary" size="md" className="w-full" loading={busy} disabled={busy}>Send reset link</Button>
          </form>
        )}
        <Link href="/auth/sign-in" className="mt-5 inline-flex items-center gap-1 text-xs text-brand-700 hover:underline"><ArrowLeft className="size-3.5" />Back to sign in</Link>
      </div>
    </div>
  );
}
