import { requireUser } from "@/lib/auth/guard";
import { AutomationError, automationFailure, deleteSuiteSchedule, setSuiteSchedule } from "@/lib/suite-automation";

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return Response.json({ error: "Sign in to continue." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  try {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) throw new AutomationError("Cross-origin requests are not allowed.", 403);
    let input: unknown;
    try { input = await request.json(); } catch { throw new AutomationError("Request body must be valid JSON."); }
    if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some((key) => key !== "intervalMinutes")) throw new AutomationError("Provide only intervalMinutes.");
    const intervalMinutes = "intervalMinutes" in input ? input.intervalMinutes : undefined;
    if (typeof intervalMinutes !== "number") throw new AutomationError("intervalMinutes must be a number.");
    const schedule = await setSuiteSchedule(user.id, (await params).id, intervalMinutes);
    return Response.json({ schedule }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return automationFailure(error); }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return Response.json({ error: "Sign in to continue." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  try {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) throw new AutomationError("Cross-origin requests are not allowed.", 403);
    await deleteSuiteSchedule(user.id, (await params).id);
    return Response.json({ schedule: null }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return automationFailure(error); }
}
