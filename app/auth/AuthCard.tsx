"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, Loader2, LockKeyhole, Mail, UserRound } from "lucide-react";
import { authClient } from "@/lib/auth/client";
import { Button } from "@/components/ui/button";
import { AuthFrame, FormMessage, IconField } from "./AuthFrame";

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
    if (new URLSearchParams(window.location.search).get("reset") === "1") setNotice("Password updated. Sign in with your new password.");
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
    <AuthFrame
      title={isSignUp ? "Create your account" : "Welcome back"}
      description={isSignUp ? "Runs, cases, findings and recordings are private to your account." : "Sign in to your runs, findings and browser evidence."}
      footer={<>{isSignUp ? "Already have an account?" : "New to the private beta?"}<Link href={isSignUp ? "/auth/sign-in" : "/auth/sign-up"} className="ml-1 font-medium text-primary hover:underline">{isSignUp ? "Sign in" : "Create an account"}</Link></>}
    >
      <div className="grid gap-4">
        <Button variant="outline" className="w-full" onClick={() => void google()} disabled={busy}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1z" /><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23z" /><path fill="#FBBC05" d="M5.84 14.1A6.6 6.6 0 0 1 5.5 12c0-.73.13-1.44.34-2.1V7.06H2.18A11 11 0 0 0 1 12c0 1.78.43 3.45 1.18 4.94l3.66-2.84z" /><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15A10.56 10.56 0 0 0 12 1 11 11 0 0 0 2.18 7.06l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38z" /></svg>
          Continue with Google
        </Button>
        <div className="flex items-center gap-3 text-xs text-muted-foreground"><span className="h-px flex-1 bg-border" />or continue with email<span className="h-px flex-1 bg-border" /></div>
        <form className="grid gap-4" onSubmit={submit}>
          {isSignUp && <IconField id="auth-name" label="Name" icon={UserRound} autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={80} />}
          <IconField id="auth-email" label="Email" icon={Mail} type="email" autoComplete="email" placeholder="you@company.com" value={email} onChange={(event) => setEmail(event.target.value)} required />
          <IconField
            id="auth-password"
            label="Password"
            icon={LockKeyhole}
            type="password"
            autoComplete={isSignUp ? "new-password" : "current-password"}
            minLength={8}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
            extra={!isSignUp && <Link href="/auth/forgot-password" className="text-xs text-muted-foreground underline-offset-4 hover:text-primary hover:underline">Forgot password?</Link>}
          />
          {isSignUp && <p className="-mt-2 text-xs text-muted-foreground">At least 8 characters.</p>}
          {error && <FormMessage tone="error">{error}</FormMessage>}
          {notice && <FormMessage tone={notice.startsWith("Password updated") ? "success" : "info"}>{notice}</FormMessage>}
          <Button type="submit" className="w-full" disabled={busy}>
            {busy && <Loader2 className="animate-spin" />}
            {isSignUp ? "Create account" : "Sign in"}
            {!busy && <ArrowRight />}
          </Button>
        </form>
      </div>
    </AuthFrame>
  );
}
