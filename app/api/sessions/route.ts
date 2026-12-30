import path from "node:path";
import { connection } from "next/server";
import type { FixtureUpload } from "@/lib/agent";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { RunRequestError, startOwnedRun } from "@/lib/run-start";
import { listSessions } from "@/lib/store";
import { isSameOriginRequest } from "@/lib/request-origin";

const MAX_FIXTURES = 5;
const MAX_FIXTURE_BYTES = 10 * 1024 * 1024;

function fail(error: string, status = 400) {
  return Response.json({ error }, { status });
}

export async function GET() {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  return Response.json(await listSessions(user.id));
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return fail("Cross-origin requests are not allowed.", 403);
  const user = await requireUser();
  if (!user) return unauthorized();

  const contentType = request.headers.get("content-type") ?? "";
  let prompt: unknown;
  let suppliedOptions: unknown;
  let suppliedCredentials: unknown;
  let suppliedJira: unknown;
  let suppliedKnowledge: unknown;
  let reviewStrategy: unknown;
  let useMemory: unknown;
  const fixtures: FixtureUpload[] = [];

  if (contentType.includes("multipart/form-data")) {
    let form: FormData;
    try { form = await request.formData(); }
    catch { return fail("The upload could not be read. Try again."); }
    prompt = form.get("prompt");
    if (form.has("reviewStrategy")) {
      if (form.get("reviewStrategy") !== "true" && form.get("reviewStrategy") !== "false") return fail("Invalid strategy review option.");
      reviewStrategy = form.get("reviewStrategy") === "true";
    }
    const memory = form.getAll("useMemory");
    if (memory.length) {
      if (memory.length !== 1 || (memory[0] !== "true" && memory[0] !== "false")) return fail("Invalid QA memory option.");
      useMemory = memory[0] === "true";
    }
    const rawOptions = form.get("options");
    if (typeof rawOptions === "string" && rawOptions.trim()) {
      try { suppliedOptions = JSON.parse(rawOptions); }
      catch { return fail("Run options must be valid JSON."); }
    }
    const rawCredentials = form.get("credentials");
    if (typeof rawCredentials === "string" && rawCredentials.trim()) {
      try { suppliedCredentials = JSON.parse(rawCredentials); }
      catch { return fail("Test account details must be valid JSON."); }
    }
    const rawJira = form.get("jira");
    if (typeof rawJira === "string" && rawJira.trim()) {
      try { suppliedJira = JSON.parse(rawJira); }
      catch { return fail("Jira options must be valid JSON."); }
    }
    const rawKnowledge = form.get("knowledgeBaseId");
    if (typeof rawKnowledge === "string" && rawKnowledge.trim()) suppliedKnowledge = rawKnowledge.trim();
    for (const [key, value] of form.entries()) {
      if (key !== "fixtures" || !(value instanceof File)) continue;
      if (fixtures.length >= MAX_FIXTURES) return fail(`At most ${MAX_FIXTURES} fixture files can be attached.`);
      if (value.size > MAX_FIXTURE_BYTES) return fail(`Fixture ${value.name} exceeds the 10 MiB limit.`);
      const name = path.basename(value.name);
      if (!name || name.startsWith(".")) return fail("Fixture file names must be plain names.");
      fixtures.push({ name, data: Buffer.from(await value.arrayBuffer()) });
    }
  } else {
    let body: unknown;
    try { body = await request.json(); }
    catch { return fail("Request body must be a JSON object."); }
    if (body === null || typeof body !== "object" || Array.isArray(body)) return fail("Request body must be a JSON object.");
    const record = body as Record<string, unknown>;
    prompt = record.prompt;
    suppliedOptions = record.options;
    suppliedCredentials = record.credentials;
    suppliedJira = record.jira;
    suppliedKnowledge = record.knowledgeBaseId;
    reviewStrategy = record.reviewStrategy;
    useMemory = record.useMemory;
  }

  try {
    const session = await startOwnedRun(user.id, { prompt, options: suppliedOptions, credentials: suppliedCredentials, jira: suppliedJira, knowledgeBaseId: suppliedKnowledge, fixtures, reviewStrategy, useMemory });
    return Response.json({ id: session.id });
  } catch (error) {
    if (error instanceof RunRequestError) return fail(error.message, error.status);
    console.error("Failed to start session:", error);
    return Response.json({ error: "Unable to start the run. Check the server logs and try again." }, { status: 500 });
  }
}
