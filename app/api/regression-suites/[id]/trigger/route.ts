import { connection } from "next/server";
import { handleSuiteTrigger } from "@/lib/suite-automation";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleSuiteTrigger(request, (await params).id);
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  await connection();
  return handleSuiteTrigger(request, (await params).id);
}
