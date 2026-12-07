import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { rename, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { Bug, Session } from "./types";
import { reproductionSegments } from "./replay";

const exec = promisify(execFile);
const globalClips = globalThis as typeof globalThis & { __qaClips?: Map<string, Promise<string>> };
const pending = globalClips.__qaClips ??= new Map<string, Promise<string>>();

export async function issueClip(dir: string, bug: Bug, source: Pick<Session, "videos">): Promise<string | null> {
  const segments = reproductionSegments(bug, source);
  if (!segments.length) return null;
  const files = await Promise.all(segments.map(async (part) => {
    const file = path.join(dir, part.video);
    const info = await stat(file);
    return { file, size: info.size, mtime: info.mtimeMs };
  }));
  const hash = createHash("sha256").update(JSON.stringify({ version: 1, segments, files })).digest("hex").slice(0, 24);
  const name = `issue-${hash}.webm`;
  const destination = path.join(dir, name);
  try {
    if ((await stat(destination)).size > 0) return name;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const existing = pending.get(destination);
  if (existing) return existing;
  const job = (async () => {
    const temporary = path.join(dir, `issue-${randomUUID()}.tmp.webm`);
    try {
      const args = ["-hide_banner", "-loglevel", "error", "-nostdin", "-y"];
      segments.forEach((part, i) => {
        args.push("-ss", String(part.start), "-t", String(part.end - part.start), "-i", files[i].file);
      });
      const filters = segments.map((_, i) => `[${i}:v]setpts=PTS-STARTPTS[v${i}]`);
      const output = segments.length === 1 ? "[v0]" : "[out]";
      if (segments.length > 1) filters.push(`${segments.map((_, i) => `[v${i}]`).join("")}concat=n=${segments.length}:v=1:a=0[out]`);
      args.push("-filter_complex", filters.join(";"), "-map", output, "-an", "-c:v", "libvpx", "-deadline", "realtime", "-cpu-used", "8", "-b:v", "1M", "-pix_fmt", "yuv420p", temporary);
      // Re-encode: stream-copy can retain unrelated frames preceding a keyframe.
      await exec(process.env.FFMPEG_PATH || "ffmpeg", args, { windowsHide: true, timeout: 120_000, maxBuffer: 1024 * 1024 });
      if (!(await stat(temporary)).size) throw new Error("Issue clip encoder produced an empty file.");
      await rename(temporary, destination);
      return name;
    } finally {
      await unlink(temporary).catch(() => {});
    }
  })();
  pending.set(destination, job);
  try { return await job; }
  finally { if (pending.get(destination) === job) pending.delete(destination); }
}
