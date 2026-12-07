"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ArrowLeft, Loader2, LockKeyhole } from "lucide-react";
import { authClient } from "@/lib/auth/client";
import { Button } from "@/components/ui/button";
import { AuthFrame, FormMessage, IconField } from "../AuthFrame";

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
    <AuthFrame
      title="Choose a new password"
      description="Use at least 8 characters."
      footer={<Link href="/auth/forgot-password" className="inline-flex items-center gap-1 font-medium text-primary hover:underline"><ArrowLeft className="size-3.5" />Request a new link</Link>}
    >
      {!token ? (
        <FormMessage tone="info">This reset link is missing its token. Request a new link from the sign-in page.</FormMessage>
      ) : (
        <form className="grid gap-4" onSubmit={submit}>
          <IconField id="new-password" label="New password" icon={LockKeyhole} type="password" autoComplete="new-password" minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} required />
          <IconField id="confirm-password" label="Confirm new password" icon={LockKeyhole} type="password" autoComplete="new-password" minLength={8} value={confirm} onChange={(event) => setConfirm(event.target.value)} required />
          {error && <FormMessage tone="error">{error}</FormMessage>}
          <Button type="submit" className="w-full" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Update password</Button>
        </form>
      )}
    </AuthFrame>
  );
}
