"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, LockKeyhole, Mail, UserRound } from "lucide-react";
import { authClient } from "@/lib/auth/client";
import { Button } from "@/app/qascade/components/ui/Button";
import { AiIcon } from "@/app/qascade/components/ui/AiIcon";

export default function AuthCard({ mode }: { mode: "sign-in" | "sign-up" }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const isSignUp = mode === "sign-up";

  useEffect(() => {
    let cancelled = false;
    void authClient.getSession().then(({ data }) => {
      if (!cancelled && data?.user) window.location.assign("/overview");
    }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (isSignUp) {
        const { error: signUpError } = await authClient.signUp.email({ name: name.trim(), email: email.trim(), password });
        if (signUpError) {
          setError(signUpError.message ?? "Could not create the account.");
          return;
        }
        const { data } = await authClient.getSession();
        if (data?.user) {
          window.location.assign("/overview");
        } else {
          setNotice("Account created. Check your email to verify it, then sign in.");
        }
      } else {
        const { error: signInError } = await authClient.signIn.email({ email: email.trim(), password });
        if (signInError) {
          setError(signInError.message ?? "Email or password is incorrect.");
          return;
        }
        window.location.assign("/overview");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Authentication failed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function google() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const { error: socialError } = await authClient.signIn.social({ provider: "google", callbackURL: `${window.location.origin}/overview` });
      if (socialError) setError(socialError.message ?? "Google sign-in is not available.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Google sign-in failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="w-full max-w-md">
      <div className="mb-5 flex items-center gap-3">
        <span className="flex size-10 items-center justify-center rounded-xl bg-brand-600 text-snow"><AiIcon className="size-6" /></span>
        <div>
          <div className="text-[15px] font-semibold tracking-[0.08em] text-ink-900">QASCADE</div>
          <div className="text-[11px] text-ink-500">Browser testing workspace · private beta</div>
        </div>
      </div>

      <div className="card p-6">
        <h1 className="text-xl font-semibold tracking-tight text-ink-900">{isSignUp ? "Create your account" : "Sign in"}</h1>
        <p className="mt-1 text-xs leading-relaxed text-ink-500">
          {isSignUp ? "Runs, cases, findings and recordings are scoped to your account." : "Continue to your runs, findings and browser evidence."}
        </p>

        <form className="mt-5 space-y-3" onSubmit={submit}>
          {isSignUp && (
            <label className="block">
              <span className="label">Name</span>
              <div className="relative mt-1">
                <UserRound className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-400" />
                <input className="input pl-8" autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={80} />
              </div>
            </label>
          )}
          <label className="block">
            <span className="label">Email</span>
            <div className="relative mt-1">
              <Mail className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-400" />
              <input className="input pl-8" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
            </div>
          </label>
          <label className="block">
            <span className="label">Password</span>
            <div className="relative mt-1">
              <LockKeyhole className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-400" />
              <input className="input pl-8" type="password" autoComplete={isSignUp ? "new-password" : "current-password"} minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} required />
            </div>
          </label>
          {!isSignUp && <div className="text-right"><Link href="/auth/forgot-password" className="text-[10px] text-brand-700 hover:underline">Forgot password?</Link></div>}

          {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
          {notice && <p role="status" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">{notice}</p>}

          <Button type="submit" variant="primary" size="md" className="w-full" loading={busy} iconRight={ArrowRight} disabled={busy}>
            {isSignUp ? "Create account" : "Sign in"}
          </Button>
        </form>

        <div className="my-4 flex items-center gap-3 text-[10px] uppercase tracking-wide text-ink-400"><span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" /></div>
        <Button size="md" className="w-full" onClick={() => void google()} disabled={busy}>
          Continue with Google
        </Button>

        <p className="mt-5 text-center text-xs text-ink-500">
          {isSignUp ? "Already have an account? " : "New to the private beta? "}
          <Link href={isSignUp ? "/auth/sign-in" : "/auth/sign-up"} className="font-medium text-brand-700 hover:underline">
            {isSignUp ? "Sign in" : "Create an account"}
          </Link>
        </p>
      </div>

      <p className="mt-4 text-center text-[10px] leading-relaxed text-ink-400">
        Only test sites you are authorized to test. Runs use real browser sessions and may capture page content.
      </p>
    </div>
  );
}
