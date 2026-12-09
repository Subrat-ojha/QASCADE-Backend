import { connection } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { archiveSuite, getSuiteDetail, saveSuite, SuiteError, suiteFailure, suiteRequest } from "@/lib/suite-service";

type Context = { params: Promise<{ id: string }> };
export async function GET(_request: Request, { params }: Context) {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    const detail = await getSuiteDetail(user.id, (await params).id);
    if (!detail) throw new SuiteError("Regression suite not found.", 404);
    return Response.json(detail);
  } catch (error) { return suiteFailure(error); }
}
export async function PUT(request: Request, { params }: Context) {
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    const { input, fixtures } = await suiteRequest(request);
    return Response.json({ suite: await saveSuite(user.id, (await params).id, input, fixtures) });
  } catch (error) { return suiteFailure(error); }
}
export async function DELETE(request: Request, { params }: Context) {
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    const { input, fixtures } = await suiteRequest(request);
    if (fixtures.length) throw new SuiteError("Archiving does not accept fixture uploads.");
    await archiveSuite(user.id, (await params).id, input.revision);
    return Response.json({ archived: true });
  } catch (error) { return suiteFailure(error); }
}
