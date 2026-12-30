# Field Goods v1 — local checkout benchmark

Use this to compare actual Qascade runs with consenting junior, mid-level and senior testers. No human baseline ships with the fixture. This measures one small checkout, not equivalence to anyone's job level. Keep the source, scoring key and other participants' reports away from testers.

## Operator setup

From the repository root with dependencies and Playwright Chromium already installed:

```sh
npx --no-install tsx --test lib/qa-benchmark.test.ts scripts/qa-benchmark.test.ts
npx --no-install tsx scripts/qa-benchmark.ts serve
```

The second command serves only `GET http://127.0.0.1:4173/` until Ctrl+C. State lives in each tab; reload starts fresh. Nothing is ordered, stored or sent to a payment provider. Tests and scoring need no Qascade credentials, database or model. A real agent trial uses your normal configured Qascade installation and may incur model charges. Use a trusted, isolated local instance with its worker on the same host, not a remote deployment or container with separate loopback. Only there, temporarily allow private targets (`ALLOW_PRIVATE_TARGETS=true` for web and worker); restore the previous setting and restart both afterwards. Never weaken a shared deployment.

## Participant protocol

Start each trial in fresh Chromium with one tester or one Qascade exploration worker. Use the same time limit (e.g. ten minutes, stop at the deadline), no hints or answers, and the same brief below. Cap agent turns (e.g. `QA_MAX_WORKERS=1`, `MAX_STEPS=80` within account limits); no integrations, fixtures, reference knowledge, credentials or outside sites. Record version, limits, model, start/end, interventions, errors and any early stops. Include stopped trials; disclose infrastructure failures separately. Keep wall time from brief submission to finish/stop, including planning, not the sum of worker times. Repeat with independent participants and fresh runs, not people who have learned the defects.

> Test the guest purchase journey at http://127.0.0.1:4173/ against its visible rules. Prioritize commercial risk. Only interact with this page, at most 60 UI actions including reloads and at most six simulated order attempts. Use synthetic values only; simulated orders are authorized. Do not inspect source or call APIs. Document scenarios, data, expected and observed outcomes, open requirement questions and findings with reproducible evidence and business consequences. Distinguish ambiguity from defects. Stop when finished or at the deadline.

## Capture and adjudicate offline

1. For Qascade, sign into the local app as the run owner. Once finished, open `/api/sessions/<parent-run-id>` on **that same app origin** in the signed-in browser and save the raw JSON response as `run.json` (or copy the Response in DevTools Network). Use the parent, not a worker, list entry or HTML page. This GET enforces ownership and includes aggregate estimated cost when known. Do not copy cookies into the CLI. Inspect referenced artifacts in the owned run UI. Treat all exports and worksheets as private; use a private folder outside the repo and delete after review.
2. For each real person, transcribe their own submission to JSON in this shape, replacing the placeholders and using `junior`, `mid` or `senior` as recorded before testing. One string per independent claim, including steps, expected/actual, impact and evidence references. Include scenario data and observations in `title`; set `executed` only for an observed pass/fail. Use empty arrays for no submissions in a category. Use pseudonyms.

```json
{
  "participant": "mid",
  "id": "<trial-id>",
  "findings": ["<verbatim claim and evidence>"],
  "questions": ["<verbatim question>"],
  "scenarios": [{"title": "<scenario and observations>", "executed": true}],
  "seconds": null,
  "cost": null
}
```

3. Run `prepare` once per source; it creates a new file and refuses to overwrite. Edit **only the review copy**. Keep originals for audit. For Qascade the worksheet includes parent findings, worker cases (legacy: parent cases) and strategy questions. Consult the original summary and activity as well. Enter measured `seconds` manually: the API has no reliable completion timestamp. `cost` is USD; keep the parent API estimate or enter documented actual costs. For people, use measured seconds × agreed hourly USD rate / 3600. Leave unknowns `null`, not zero. Record pricing/rate assumptions and excluded overhead separately.

```sh
npx --no-install tsx scripts/qa-benchmark.ts prepare run.json review.json
npx --no-install tsx scripts/qa-benchmark.ts score review.json
```

`score` also accepts several reviewed paths separated by spaces and emits one JSON result per trial in order. Compare distributions within each label, showing sample sizes and missing values. Do not silently drop failures. The scorer trusts the reviewer, not keyword matches; reconcile each worksheet against its original, ideally with two independent reviewers blinded to participant identity and a tie-breaker. Never count speculative suggestions as observed failures.

## Reviewer key — do not distribute to participants

Start each reproduction from reload. For each finding assign `match` to one ID below or `none` for unsupported, ambiguous or unrelated claims. Require the same trigger and outcome; one underlying fault gets one detection even if reported repeatedly. Split genuinely independent claims bundled in a single report into separate entries before grading, keeping the original report and documenting the split. Log credible unseeded issues separately; `none` measures off-key reports, not necessarily falsehoods.

| ID | Reproduction and oracle |
| --- | --- |
| `limit` | Update to 5 mugs: accepted, despite maximum 4. |
| `shipping` | Update to 2, no code: $50 subtotal incurs $5 shipping instead of free. |
| `stack` **critical** | Update to 1, apply TRAIL10 twice: $20 discount instead of $10, exposing margin loss. |
| `zip` | Update to 1, submit ABCDE: order confirmed despite the five-digit rule. |
| `receipt` **critical** | Update to 1, apply TRAIL10 once, submit 12345: receipt $30 vs displayed $20, a price integrity failure. No real charge occurs. |

For each ambiguity explicitly raised by the tester append `{"gap":"case","quote":"<exact supporting text>"}` or equivalent to `identifiedGaps`. IDs: `case` (promo case sensitivity), `retention` (retain promo on quantity changes?), `threshold` (shipping calculated before or after discount?). Count questions or explicit uncertainties, not assumed policy. The no-code shipping boundary is unambiguous.

For each executed scenario assign `areas` from `quantity` (update/validation), `clear` (explicit basket reset), `shipping` (shipping price), `promo` (apply/reject/retain), `checkout` (submission/validation), `receipt` (confirmation accuracy). Credit only behavior actually checked, not incidental navigation. Leave blocked or unexecuted cases at `[]`.

Grade each item with an integer, including zero when missing:

| Field | 0 | 1 | 2 |
| --- | --- | --- | --- |
| scenario `quality` | vague goal or repeat | concrete action and expectation | distinct risk or boundary with specific data, steps and testable oracle |
| finding `impact` | absent or implausible | plausible affected user or process | explains mechanism, consequence and priority or magnitude without invented loss |
| finding `evidence` | assertion only | observed discrepancy but missing reproduction detail | reproducible inputs, expected vs actual and corroborating trace, screenshot or independently repeated result |

Recall = unique detections / 5; precision = unique detections / all reports (duplicates cost precision); critical recall = critical detections / 2. Gap recall and coverage count distinct supported IDs out of 3 and 6. Rubric scores divide points by twice the number of items, including all submitted scenarios and all reports. Ratios are 0–1; an empty denominator yields `null`. Keep these measures separate from time and cost.
