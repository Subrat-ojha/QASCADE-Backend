import path from "node:path";
import type { FixtureUpload } from "./agent";
import { GithubError } from "./github";
import { RunRequestError } from "./run-start";

export async function impactRequest(request: Request): Promise<{ input: Record<string, unknown>; fixtures: FixtureUpload[] }> {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) throw new RunRequestError("Cross-origin requests are not allowed.", 403);
  const fixtures: FixtureUpload[] = [];
  let input: unknown;
  if (request.headers.get("content-type")?.includes("multipart/form-data")) {
    const form = await request.formData();
    const payload = form.get("payload");
    if (typeof payload !== "string") throw new RunRequestError("The impact request is missing its payload.");
    try { input = JSON.parse(payload); } catch { throw new RunRequestError("The request payload must be valid JSON."); }
    for (const file of form.getAll("fixtures")) {
      if (!(file instanceof File)) throw new RunRequestError("Fixtures must be uploaded files.");
      if (fixtures.length >= 5 || file.size > 10 * 1024 * 1024) throw new RunRequestError("Attach at most 5 fixtures, each no larger than 10 MiB.");
      const name = path.basename(file.name);
      if (!name || name.startsWith(".")) throw new RunRequestError("Fixture names must be plain file names.");
      fixtures.push({ name, data: Buffer.from(await file.arrayBuffer()) });
    }
  } else {
    try { input = await request.json(); } catch { throw new RunRequestError("Request body must be valid JSON."); }
  }
  if (input === null || typeof input !== "object" || Array.isArray(input)) throw new RunRequestError("Request body must be an object.");
  return { input: input as Record<string, unknown>, fixtures };
}

export function impactFailure(error: unknown) {
  if (error instanceof RunRequestError || error instanceof GithubError) return Response.json({ error: error.message }, { status: error.status });
  console.error("Change-impact request failed:", error instanceof Error ? error.message : "Unknown failure");
  return Response.json({ error: "Change Impact is unavailable. Check the server configuration, database migration and logs." }, { status: 500 });
}
