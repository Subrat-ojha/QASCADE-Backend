import { requireUser, unauthorized } from "@/lib/auth/guard";
import { runConnectedImpact } from "@/lib/impact-service";
import { impactFailure, impactRequest } from "@/lib/impact-http";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    const { input, fixtures } = await impactRequest(request);
    const impact = await runConnectedImpact(user.id, (await params).id, input, fixtures, request.signal);
    return Response.json({ impact });
  } catch (error) { return impactFailure(error); }
}
