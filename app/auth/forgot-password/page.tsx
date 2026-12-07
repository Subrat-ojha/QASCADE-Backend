"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ArrowLeft, Loader2, Mail } from "lucide-react";
import { authClient } from "@/lib/auth/client";
import { Button } from "@/components/ui/button";
import { AuthFrame, FormMessage, IconField } from "../AuthFrame";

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
    <AuthFrame
      title="Reset your password"
      description="Enter the email on your account. If it exists, we send a reset link."
      footer={<Link href="/auth/sign-in" className="inline-flex items-center gap-1 font-medium text-primary hover:underline"><ArrowLeft className="size-3.5" />Back to sign in</Link>}
    >
      {sent ? (
        <FormMessage tone="success">If that address has an account, a reset email is on its way. Check the inbox and spam folder.</FormMessage>
      ) : (
        <form className="grid gap-4" onSubmit={submit}>
          <IconField id="reset-email" label="Email" icon={Mail} type="email" autoComplete="email" placeholder="you@company.com" value={email} onChange={(event) => setEmail(event.target.value)} required />
          {error && <FormMessage tone="error">{error}</FormMessage>}
          <Button type="submit" className="w-full" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Send reset link</Button>
        </form>
      )}
    </AuthFrame>
  );
}
