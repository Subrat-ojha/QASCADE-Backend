import { connection } from "next/server";
import { getRuntimeDefaults } from "@/lib/agent";
import type { RuntimeInfo } from "@/lib/types";

export async function GET() {
  await connection();
  const runtime: RuntimeInfo = {
    configured: Boolean(process.env.LLM_API_KEY),
    browser: "Chromium",
    ...getRuntimeDefaults(),
    fixtures: [],
  };
  return Response.json(runtime);
}
