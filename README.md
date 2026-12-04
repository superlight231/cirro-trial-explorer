# Glioblastoma Trial Explorer

A small, static explorer for every study that
[ClinicalTrials.gov](https://clinicaltrials.gov)'s condition search returns for "glioblastoma" and
that started, or is scheduled to start, on or after January 1, 2023 (503 studies on December 3,
2026). The search also returns related gliomas and multi-cancer studies, matched through glioblastoma or a
registry synonym such as grade IV astrocytoma. It answers one reader question first: **where is
current research in the development pipeline, and which studies can patients join today?** Then it
lets the reader drill into the individual records behind each answer.

The set is defined by a rule, not a ranking: it contains every match, so its counts describe the
registry's current glioblastoma research, and a trial only leaves it if its record changes (for example, its
start date moves before 2023). Studies with no start date, mostly expanded-access programs, are not
included.

- **Overview chart:** trials counted by phase (rows) and status (columns). Every non-zero cell and row or
  column total is a button that filters the list to exactly those trials, so the chart and the records always agree.
- **List:** search, filter by study type or data caveat, and sort. Filters live in the URL, so any
  view can be shared or bookmarked.
- **Trial pages:** the sponsor's summary, key facts with "?" definitions for jargon, a timeline
  that separates actual from estimated dates, and a link to the official record.
- **Honesty about the data:** missing or suspicious values (no enrollment figure, an estimated date
  that has already passed, a status not verified in a year) are flagged, never hidden.

Exercise submission for Cirro (Option 2: Clinical Trial Explorer). The AWS production plan is in
[`docs/aws-production-plan.md`](docs/aws-production-plan.md).

## Run it

Requires Node.js 22.18 or newer (the data scripts are TypeScript run directly by Node).

```bash
npm install
npm run dev          # http://localhost:5173
npm run build && npm run preview   # production build
```

| Command | What it does |
|---|---|
| `npm test` | Pipeline and UI tests (Vitest, Testing Library) |
| `npm run lint` / `npm run typecheck` | oxlint / TypeScript |
| `npm run data:fetch` | Downloads a fresh raw snapshot from the ClinicalTrials.gov API into `data/raw/` |
| `npm run data:build` | Normalizes the newest raw file and publishes it to `public/data/` |
| `npm run data:check` | Fails if `public/data/` doesn't match a fresh build (used in CI) |

Pushing to `main` on GitHub deploys to GitHub Pages through `.github/workflows/deploy.yml` (enable
Pages with "GitHub Actions" as the source).

## Data

```
data/raw/ctgov-glioblastoma-<date>.json             API results, stored unchanged with fetch metadata (input)
data/vocabulary.json                                hand-written labels and plain-language definitions
public/data/manifest.json                           pointer to the current snapshot (output)
public/data/snapshots/<id>/trials.json              every trial, without the long text (output, immutable)
public/data/snapshots/<id>/records/<NCT id>.json    one full trial record each (output, immutable)
public/data/snapshots/<id>/vocabulary.json          vocabulary published with them (output, immutable)
```

**Why JSON.** Trials are nested (several conditions, interventions, outcomes, countries per trial),
which CSV can't represent without side tables, and the browser parses JSON natively. SQLite or Parquet
would add a WebAssembly reader for no benefit at this size.

**Why a list file plus one record per trial.** Summaries, eligibility criteria and full descriptions
are about 3 MB of the ~3.8 MB of per-trial records, but only the trial page shows them. `trials.json`
holds everything the chart, search and list need (~590 KB, ~100 KB gzipped), so the overview loads
quickly; a trial page then loads its own record (about 7 KB). Search covers titles, conditions,
keywords, interventions, sponsors and site countries, which are all in the list file.

**Why a manifest and snapshots.** The app loads `manifest.json` first, then the snapshot it names.
Snapshot folders are never changed after they are written (their ID includes a hash of the content),
so they can be cached forever. Publishing writes the snapshot first and the manifest last, so a
reader always gets one complete, consistent set of files, never half an update. The app double-checks
that the trials file belongs to the manifest's snapshot, and that a record holds the trial it asked
for. The same layout drives the production update process in the AWS plan.

**Why the vocabulary is data.** Phases, statuses, study types and caveats are coded values
(`PHASE1_PHASE2`, `ACTIVE_NOT_RECRUITING`). Their labels, chart order and explanations live in
`vocabulary.json`, published inside each snapshot. The UI reads them from there. A value the
vocabulary doesn't know is shown as "not reported" and flagged, and the build fails if the vocabulary
is missing a key the pipeline can produce.

### A trial record

```jsonc
{
  "id": "NCT06687681",
  "status": "RECRUITING",             // registry value; vocabulary maps it to the "Open to enrollment" group
  "phase": "PHASE2",                  // ["PHASE1","PHASE2"] becomes "PHASE1_PHASE2"; none becomes "NOT_REPORTED", "OBSERVATIONAL" or "NA"
  "enrollment": { "count": 40, "estimated": true },   // count is null when not reported
  "dates": {
    "start": { "date": "2024-11-25", "estimated": false },
    "primaryCompletion": { "date": "2025-11-25", "estimated": true },  // estimate already in the past
    "statusVerified": "2025-04"       // month-only dates stay month-only, never padded to a fake day
  },
  "eligibility": { "minAge": "3 Years" },  // ages kept as written, e.g. "36 Months"
  "notes": ["STATUS_NOT_VERIFIED", "OVERDUE_ESTIMATE"]  // data caveats shown to the reader
}
```

See `src/data/types.ts` for the full schema.

### Handling missing or unusual values

| Situation | Handling |
|---|---|
| Download was made with a different query than `pipeline/source.ts` | Build fails until the data is fetched again |
| Download has fewer studies than the registry reports | Build fails, so a partial set is never published |
| No NCT number or title | Record rejected and logged; over 5% rejected fails the build |
| Duplicate NCT number | Build fails |
| Missing enrollment, summary or locations | Kept as `null`/empty, flagged as a caveat |
| Study with no phase | Interventional or unknown type: "Phase not reported" plus a caveat. Observational: its own "Observational" row, so the chart's phase rows stay about treatments. Expanded access: "No phase". |
| Missing status or study type, or unknown phase, status or study type | Mapped to "not reported", flagged `UNRECOGNIZED_VALUE` |
| Unknown sponsor class | Left out of the trial page, flagged `UNRECOGNIZED_VALUE` |
| Running study with an estimated start or completion date that has passed | Flagged `OVERDUE_ESTIMATE` (the record is probably stale) |
| Running study whose status wasn't verified in 12 months | Flagged `STATUS_NOT_VERIFIED` |
| Month-only dates, ages in months or weeks | Kept at their real precision and units |
| Registry Markdown escapes (`\>`, `\[`) and paired `**bold**` markers | Removed (lone footnote asterisks stay) |
| The same intervention listed for several arms | Listed once |
| HTML entities typed into the text (`&lt;`, `&amp;lt;`) | Decoded |

## Project layout

```
pipeline/     fetch, normalize, validate and publish the data (+ tests)
src/data/     types, snapshot loading, filters, formatting
src/components/  explore page, chart, list, trial page, glossary terms
docs/         AWS production plan
```

## License

[MIT](LICENSE)
