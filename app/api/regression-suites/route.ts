import { connection } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { listSuites, saveSuite, suiteFailure, suiteRequest } from "@/lib/suite-service";

export async function GET() {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  try { return Response.json({ suites: await listSuites(user.id) }); }
  catch (error) { return suiteFailure(error); }
}
export async function POST(request: Request) {
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    const { input, fixtures } = await suiteRequest(request);
    return Response.json({ suite: await saveSuite(user.id, null, input, fixtures) }, { status: 201 });
  } catch (error) { return suiteFailure(error); }
}
