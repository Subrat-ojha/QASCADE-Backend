import { findingKey } from "./finding-id";
import { KnowledgeError, normalizeKnowledge, type KnowledgeBase } from "./knowledge-model";
import type { Session } from "./types";

export type LessonSource = { reference: string; title: string; detail?: string };

// Only generated references cross into Testing notes. Even case IDs can be model-written.
export function lessonSources(run: Pick<Session, "id" | "bugs" | "workers" | "testCases" | "events" | "strategy">) {
  const sources: LessonSource[] = run.bugs.map((bug) => ({
    reference: `Finding ${findingKey(run.id, bug.id)}`, title: bug.title, detail: bug.actual,
  }));
  const groups = run.workers?.length ? run.workers : [run];
  groups.forEach((group, worker) => group.testCases?.forEach((item, index) => {
    if (item.status === "blocked") sources.push({
      reference: `Blocked case ${worker + 1}.${index + 1}`, title: `${item.id} · ${item.title}`, detail: item.notes,
    });
  }));
  run.strategy?.questions.forEach((title, index) => sources.push({
    reference: `Clarification ${index + 1}`, title, detail: run.strategy?.answers,
  }));
  if (run.strategy?.answers && !run.strategy.questions.length) sources.push({ reference: "Strategy clarification", title: run.strategy.answers });
  run.events.forEach((event, index) => {
    if (event.type === "guidance") sources.push({ reference: `Guidance event ${index + 1}`, title: event.text });
  });
  return sources;
}

export function lessonDraft(previous: KnowledgeBase | null, name: string, runId: string, source: LessonSource, text: string) {
  const lesson = text.replace(/\s+/g, " ").trim();
  if (!lesson || /[\p{Cc}\p{Cf}]|<<<|>>>/u.test(lesson)) throw new KnowledgeError("Write a plain-text lesson without hidden characters or prompt delimiters.");
  const notes = previous?.sections.qaNotes ?? "";
  const reference = `[Run ${runId} · ${source.reference}]`;
  const duplicate = notes.split("\n").some((line) => {
    const body = line.replace(/\s+/g, " ").trim().replace(/^[-*] /, "");
    return body.startsWith(`${reference} `) || body.replace(/^\[Run [^\]]+\] /, "").toLowerCase() === lesson.toLowerCase();
  });
  if (duplicate) throw new KnowledgeError("This source or lesson is already in Testing notes. Edit it in Knowledge instead.");
  const qaNotes = `${notes ? `${notes}\n` : ""}- ${reference} ${lesson}`;
  const draft = { ...(previous ?? { name }), sections: { ...previous?.sections, qaNotes } };
  // Validate locally before sending any text, but submit the original revision for the server's CAS.
  normalizeKnowledge(draft, previous, previous?.id ?? "");
  return draft;
}
