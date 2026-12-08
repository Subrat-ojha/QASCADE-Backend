/**
 * Display ID for a finding, unique across runs: the first 8 characters of its parent run id and
 * the finding's number in that run, e.g. QAS-3F9A2C1D-02. Derived, never stored, so older findings
 * get one too. Routes, Jira rows and record_test keep the numeric per-run id.
 */
export function findingKey(runId: string, bugId: number) {
  const run = runId.replace(/[^a-z0-9]/gi, "").slice(0, 8).toUpperCase();
  return `QAS-${run}-${String(bugId).padStart(2, "0")}`;
}
