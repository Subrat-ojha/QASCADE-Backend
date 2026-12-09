import { requireUser, unauthorized } from "@/lib/auth/guard";
import { importSuiteCases, SuiteError, suiteFailure, suiteRequest } from "@/lib/suite-service";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    const { input, fixtures } = await suiteRequest(request);
    if (fixtures.length) throw new SuiteError("Import history without fixture uploads; attach fixtures when saving the suite.");
    return Response.json(await importSuiteCases(user.id, (await params).id, input));
  } catch (error) { return suiteFailure(error); }
}
