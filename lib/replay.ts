import type { Bug, ReplaySegment, Session } from "./types";

export function reproductionSegments(bug: Bug, source: Pick<Session, "videos">): ReplaySegment[] {
  if (bug.replay?.kind !== "reproduction" || !bug.replay.segments.length) return [];
  const available = new Set(source.videos);
  const segments = bug.replay.segments;
  // Never silently omit a missing cross-tab part or substitute broad session context.
  if (segments.some((part) => !available.has(part.video) || !/^[a-zA-Z0-9_-]+\.webm$/.test(part.video) ||
      !Number.isFinite(part.start) || !Number.isFinite(part.end) || part.start < 0 || part.end <= part.start)) return [];
  return segments;
}
