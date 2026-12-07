import { Suspense } from "react";
import ResetPasswordCard from "./ResetPasswordCard";

export default function ResetPasswordPage() {
  return <Suspense fallback={<div className="text-sm text-muted-foreground">Loading password reset…</div>}><ResetPasswordCard /></Suspense>;
}
