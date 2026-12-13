import type { TestCase } from "@/lib/types";

const colors: Record<TestCase["status"], string> = {
  pending: "bg-[#383838]",
  running: "bg-primary",
  passed: "bg-[#3dff6a]",
  failed: "bg-[#ff4040]",
  blocked: "bg-amber-500",
  not_applicable: "bg-[#6a6a6a]",
};
const labels: Record<TestCase["status"], string> = {
  pending: "pending", running: "running", passed: "passed", failed: "failed", blocked: "blocked", not_applicable: "skipped / not applicable",
};

export function CaseProgressStrip({ cases }: { cases: readonly TestCase[] }) {
  const counts = { pending: 0, running: 0, passed: 0, failed: 0, blocked: 0, not_applicable: 0 };
  for (const test of cases) counts[test.status]++;
  const resolved = counts.passed + counts.failed + counts.blocked + counts.not_applicable;
  const description = `${resolved} of ${cases.length} cases resolved; ${counts.passed} passed, ${counts.failed} failed, ${counts.blocked} blocked, ${counts.not_applicable} skipped, ${counts.running} running, ${counts.pending} pending`;
  return <div role="progressbar" aria-label="Test case progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={cases.length ? Math.round(resolved / cases.length * 100) : 0} aria-valuetext={description} className="min-w-0 flex-1 overflow-x-auto py-1" title={description}>
    <div className="flex h-[22px] gap-[3px]">
      {cases.map((test, index) => <span key={`${test.id}-${index}`} title={`${test.id}: ${test.title} — ${labels[test.status]}`} className={`min-w-[2px] max-w-[7px] flex-1 rounded-[2px] transition-colors duration-200 motion-reduce:transition-none ${colors[test.status]}`} />)}
    </div>
  </div>;
}
