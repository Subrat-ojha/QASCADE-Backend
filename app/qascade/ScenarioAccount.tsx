"use client";

import type { RunCredentials } from "@/lib/types";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function ScenarioAccount({ prefix, value, onChange }: { prefix: string; value: RunCredentials; onChange: (value: RunCredentials) => void }) {
  return <div className="grid gap-4 sm:grid-cols-2">
    <div className="grid gap-2"><Label htmlFor={`${prefix}-username`}>Test account username / email</Label><Input id={`${prefix}-username`} autoComplete="off" value={value.username} onChange={(event) => onChange({ ...value, username: event.target.value })} /></div>
    <div className="grid gap-2"><Label htmlFor={`${prefix}-password`}>Test account password</Label><Input id={`${prefix}-password`} type="password" autoComplete="new-password" value={value.password} onChange={(event) => onChange({ ...value, password: event.target.value })} /></div>
    <div className="grid gap-2 sm:col-span-2"><Label htmlFor={`${prefix}-login`}>Login URL (optional)</Label><Input id={`${prefix}-login`} type="url" value={value.loginUrl ?? ""} onChange={(event) => onChange({ ...value, loginUrl: event.target.value })} /></div>
    <p className="text-xs text-muted-foreground sm:col-span-2">Use a dedicated test account. Credentials are handled separately from requirements and model prompts, expire when the job ends, and must be supplied again for later validation. Never put secrets in the goal, requirements or action labels.</p>
  </div>;
}
