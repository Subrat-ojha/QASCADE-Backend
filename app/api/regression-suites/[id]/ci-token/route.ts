import { requireUser } from "@/lib/auth/guard";
import { AutomationError, automationFailure, createSuiteCiToken, revokeSuiteCiToken } from "@/lib/suite-automation";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return Response.json({ error: "Sign in to continue." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  try {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) throw new AutomationError("Cross-origin requests are not allowed.", 403);
    const token = await createSuiteCiToken(user.id, (await params).id);
    return Response.json({ token }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return automationFailure(error); }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return Response.json({ error: "Sign in to continue." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  try {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) throw new AutomationError("Cross-origin requests are not allowed.", 403);
    await revokeSuiteCiToken(user.id, (await params).id);
    return Response.json({ ciEnabled: false }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return automationFailure(error); }
}
