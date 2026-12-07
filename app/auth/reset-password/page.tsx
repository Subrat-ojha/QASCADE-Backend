import { Suspense } from "react";
import ResetPasswordCard from "./ResetPasswordCard";

export default function ResetPasswordPage() {
  return <Suspense fallback={<div className="text-sm text-ink-500">Loading password reset…</div>}><ResetPasswordCard /></Suspense>;
}
