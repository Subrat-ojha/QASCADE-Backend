import { connection } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { getSuiteDetail, runSuite, SuiteError, suiteFailure, suiteRequest } from "@/lib/suite-service";

type Context = { params: Promise<{ id: string }> };
export async function GET(_request: Request, { params }: Context) {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    const detail = await getSuiteDetail(user.id, (await params).id);
    if (!detail) throw new SuiteError("Regression suite not found.", 404);
    return Response.json({ executions: detail.executions });
  } catch (error) { return suiteFailure(error); }
}
export async function POST(request: Request, { params }: Context) {
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    const { input, fixtures } = await suiteRequest(request);
    return Response.json({ execution: await runSuite(user.id, (await params).id, input, "manual", fixtures) });
  } catch (error) { return suiteFailure(error); }
}
