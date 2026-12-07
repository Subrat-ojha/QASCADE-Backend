import { connection } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { listFindings } from "@/lib/store";

export async function GET() {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  return Response.json(await listFindings(user.id));
}
