import { readFile } from "node:fs/promises";
import path from "node:path";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { getOwnedSession, sessionDir } from "@/lib/store";

const TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".md": "text/markdown; charset=utf-8",
  ".webm": "video/webm",
};

export async function GET(request: Request, { params }: { params: Promise<{ id: string; name: string }> }) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id, name } = await params;
  const type = TYPES[path.extname(name)];
  if (!type || !(await getOwnedSession(id, user.id))) return new Response("Not found", { status: 404 });
  let file: Buffer;
  try {
    file = await readFile(path.join(sessionDir(id), path.basename(name)));
  } catch {
    return new Response("Not found", { status: 404 });
  }

  const headers = { "Content-Type": type, "Accept-Ranges": "bytes" };
  // Range requests let the video player seek.
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get("range") ?? "");
  if (range) {
    const start = Number(range[1]);
    const end = Math.min(range[2] ? Number(range[2]) : file.length - 1, file.length - 1);
    if (start > end) {
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${file.length}` } });
    }
    return new Response(new Uint8Array(file.subarray(start, end + 1)), {
      status: 206,
      headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${file.length}` },
    });
  }
  return new Response(new Uint8Array(file), { headers });
}
