import { connection } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { analyzeConnectedPull } from "@/lib/impact-service";
import { listImpacts } from "@/lib/impact-store";
import { impactFailure, impactRequest } from "@/lib/impact-http";

export async function GET() {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  try { return Response.json({ impacts: await listImpacts(user.id) }); }
  catch (error) { return impactFailure(error); }
}

export async function POST(request: Request) {
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    const { input } = await impactRequest(request);
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(180_000)]);
    return Response.json({ impact: await analyzeConnectedPull(user.id, input, signal) });
  } catch (error) { return impactFailure(error); }
}
