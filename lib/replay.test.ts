import assert from "node:assert/strict";
import test from "node:test";
import { execFile } from "node:child_process";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { reproductionSegments } from "./replay";
import { issueClip } from "./replay-clip";
import type { Bug } from "./types";

const exec = promisify(execFile);
const base: Bug = { id: 1, title: "Footer link does not navigate", severity: "low", description: "", steps: [], expected: "Navigate", actual: "No navigation", url: "http://localhost" };

test("does not substitute full recordings or broad context for a reproduction", () => {
  const source = { videos: ["video-1.webm"] };
  assert.deepEqual(reproductionSegments(base, source), []);
  assert.deepEqual(reproductionSegments({ ...base, replay: { kind: "context", segments: [{ video: "video-1.webm", start: 0, end: 60 }] } }, source), []);
});

test("rejects incomplete or invalid replay intervals instead of playing partial evidence", () => {
  const source = { videos: ["video-1.webm"] };
  for (const part of [
    { video: "video-1.webm", start: -1, end: 2 },
    { video: "video-1.webm", start: 2, end: 2 },
    { video: "video-1.webm", start: 0, end: Infinity },
    { video: "../video-1.webm", start: 0, end: 2 },
  ]) assert.deepEqual(reproductionSegments({ ...base, replay: { kind: "reproduction", segments: [part] } }, source), []);
  assert.deepEqual(reproductionSegments({ ...base, replay: { kind: "reproduction", segments: [
    { video: "video-1.webm", start: 1, end: 2 }, { video: "video-2.webm", start: 0, end: 1 },
  ] } }, source), []);
});

test("encodes only selected frames and joins cross-tab parts in order", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "qa-issue-clip-"));
  const ffmpeg = process.env.FFMPEG_PATH || "ffmpeg";
  const run = (args: string[]) => exec(ffmpeg, ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", ...args], { windowsHide: true });
  try {
    await run(["-f", "lavfi", "-i", "color=red:s=160x90:r=10:d=1", "-f", "lavfi", "-i", "color=green:s=160x90:r=10:d=1", "-f", "lavfi", "-i", "color=blue:s=160x90:r=10:d=1", "-filter_complex", "[0:v][1:v][2:v]concat=n=3:v=1:a=0[out]", "-map", "[out]", "-c:v", "libvpx", "-deadline", "realtime", path.join(dir, "video-1.webm")]);
    await run(["-f", "lavfi", "-i", "color=yellow:s=160x90:r=10:d=1", "-c:v", "libvpx", "-deadline", "realtime", path.join(dir, "video-2.webm")]);
    const bug: Bug = { ...base, replay: { kind: "reproduction", segments: [{ video: "video-1.webm", start: 1.1, end: 1.9 }] } };
    const source = { videos: ["video-1.webm", "video-2.webm"] };
    const [name, concurrent] = await Promise.all([issueClip(dir, bug, source), issueClip(dir, bug, source)]);
    assert.ok(name);
    assert.equal(name, concurrent);
    assert.equal(await issueClip(dir, bug, source), name);
    const frames = async (file: string) => (await exec(ffmpeg, ["-v", "error", "-i", path.join(dir, file), "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { encoding: "buffer", windowsHide: true, maxBuffer: 2_000_000 })).stdout;
    const size = 160 * 90 * 3;
    const green = await frames(name);
    assert.equal(green.length / size, 8, "clip must contain 0.8s, not the full 3s recording");
    for (let offset = 0; offset < green.length; offset += size) {
      assert.ok(green[offset + 1] > 90 && green[offset] < 30 && green[offset + 2] < 30, "unrelated red/blue footage must not leak into the clip");
    }
    const combined = await issueClip(dir, { ...bug, replay: { kind: "reproduction", segments: [...bug.replay!.segments, { video: "video-2.webm", start: 0.2, end: 0.6 }] } }, source);
    assert.ok(combined);
    const joined = await frames(combined);
    assert.equal(joined.length / size, 12);
    assert.ok(joined[1] > 90 && joined[0] < 30, "first part must be green");
    const last = joined.length - size;
    assert.ok(joined[last] > 200 && joined[last + 1] > 200 && joined[last + 2] < 30, "last part must be yellow");
    assert.equal(await issueClip(dir, base, source), null);
    assert.ok(!(await readdir(dir)).some((file) => file.includes(".tmp.")));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
