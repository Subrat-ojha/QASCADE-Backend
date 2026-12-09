import { connection } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { getSuiteExecution, SuiteError, suiteFailure } from "@/lib/suite-service";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; runId: string }> }) {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    const { id, runId } = await params;
    const execution = await getSuiteExecution(user.id, id, runId);
    if (!execution) throw new SuiteError("Suite execution not found.", 404);
    return Response.json({ execution });
  } catch (error) { return suiteFailure(error); }
}
