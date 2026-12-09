import { connection } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { impactDetail } from "@/lib/impact-service";
import { impactFailure } from "@/lib/impact-http";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    const result = await impactDetail(user.id, (await params).id);
    return result ? Response.json(result) : Response.json({ error: "Impact analysis not found." }, { status: 404 });
  } catch (error) { return impactFailure(error); }
}
