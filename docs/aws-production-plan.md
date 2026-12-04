# AWS production plan

How the Glioblastoma Trial Explorer would run in production on AWS. Nothing here is deployed; the
local scripts in this repository are the same steps the AWS pipeline would run.

## Summary

- The site is static. CloudFront serves the built app and the published JSON from private S3 buckets.
- There is no request-time API. The "backend" is a scheduled ingestion pipeline (EventBridge
  Scheduler → Step Functions → Lambda) that downloads ClinicalTrials.gov records, validates them and
  publishes a new **immutable snapshot**, then switches a small `manifest.json` pointer to it.
- Readers always see one complete snapshot. A failed or suspicious update never replaces the last
  good one, and rollback is a pointer change.

```mermaid
flowchart LR
  subgraph Readers
    B[Browser]
  end
  subgraph Edge
    CF[CloudFront + WAF<br/>ACM certificate, Route 53]
  end
  subgraph Storage
    SITE[(S3 site bucket<br/>index.html, assets/)]
    DATA[(S3 content bucket<br/>manifest.json, snapshots/)]
    RAW[(S3 raw bucket<br/>API downloads, private)]
  end
  subgraph Ingestion
    SCH[EventBridge Scheduler<br/>daily] --> SFN[Step Functions]
    SFN --> F[Lambda: fetch]
    SFN --> V[Lambda: build + validate]
    SFN --> P[Lambda: publish]
  end
  CTG[(ClinicalTrials.gov API)]
  CI[GitHub Actions<br/>OIDC roles]

  B --> CF
  CF -->|OAC| SITE
  CF -->|OAC| DATA
  F --> CTG
  F --> RAW
  V --> RAW
  P --> DATA
  P -->|invalidate manifest| CF
  CI --> SITE
  CI -->|cdk deploy| SFN
  SFN -->|metrics| CW[CloudWatch alarms]
  CF -->|metrics| CW
  CW --> SNS[SNS → email / Slack]
  SFN -->|approvals, run results| SNS
```

## Responsibilities

| Concern | Where it runs | Notes |
|---|---|---|
| Serve app and data | CloudFront + S3 | No servers to patch or scale. |
| Download source records | Lambda `fetch` (`pipeline/fetch.ts`) | Retries 429/5xx with backoff, stores the raw response unchanged. |
| Clean, validate, version, compare with live | Lambda `build` (`pipeline/snapshot.ts`) | Deterministic: the same download gives the same snapshot ID. In AWS it would also run the circuit breaker and no-op check (steps 3–4, not in this repo), reading the live manifest and list file. |
| Publish | Lambda `publish` (`pipeline/build.ts` publish step) | Snapshot files first, manifest last. |
| Orchestration, retries, alerts | Step Functions | One execution per run, visible history. |
| Search, filtering, chart | Browser | The list file is ~590 KB (~100 KB gzipped) for 503 trials, so client-side work is instant. Each trial page loads its own record (~7 KB). |
| Glossary and labels | Git (`data/vocabulary.json`) | Reviewed in pull requests, published inside each snapshot. |

**Why no API or database.** The data is public, read-only, small, and changes at most daily. Static
files on a CDN are cheaper, faster and have fewer failure modes than API Gateway + Lambda + a
database. The data is already split into a list file and per-trial records, so it scales to a few
thousand trials as files. I would add an API when one of these becomes true: the list file itself
grows past a few MB, we need server-side full-text search over the long text (OpenSearch
Serverless), or users can write data (accounts, saved searches).

## Hosting

- **CloudFront** distribution with two S3 origins, both private and reached through Origin Access
  Control (OAC): the default behavior goes to the site bucket, `/data/*` to the content bucket.
  `DefaultRootObject: index.html`. Route 53 alias record and an ACM certificate in `us-east-1`.
  Both behaviors use the managed `CachingOptimized` cache policy, which turns on gzip and Brotli
  (the list file goes over the wire at ~100 KB) and follows the `Cache-Control` headers below.
- **Cache-Control per path** (set as object metadata on upload):

  | Path | Cache-Control | Why |
  |---|---|---|
  | `/assets/*` (hashed names) | `public, max-age=31536000, immutable` | Content-addressed, never changes. |
  | `/index.html` | `no-cache` | Always revalidated so new deploys show up. |
  | `/favicon.svg` | `public, max-age=86400` | Unhashed, but rarely changes. |
  | `/data/manifest.json` | `public, max-age=0, s-maxage=60` | The only mutable data file: at most a minute stale at the edge, always revalidated by browsers. The app also requests it with `cache: 'no-cache'`. |
  | `/data/snapshots/*` | `public, max-age=31536000, immutable` | A snapshot ID never gets new contents. |

- **Response headers policy:** HSTS, `Content-Security-Policy: default-src 'self'; img-src 'self' data:;
  frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`.
- Hash-based URLs (`#/trials/NCT…`) mean no rewrite rules are needed. The OAC bucket policies also
  allow `s3:ListBucket`, so a missing file returns 404 rather than S3's default 403.
- **AWS WAF** with the managed common rule set and a per-IP rate limit, mainly to cap cost from abuse.

## Storage

| Bucket | Contents | Settings |
|---|---|---|
| `site` | `index.html`, `favicon.svg`, `assets/` | Versioning. CI deletes hashed assets not used by the last 3 releases, so open tabs keep working. |
| `content` | `data/manifest.json`, `data/manifests/<timestamp>.json` (history), `data/snapshots/<id>/{trials,vocabulary}.json`, `data/snapshots/<id>/records/<NCT id>.json` | Keys keep the `data/` prefix so they match the URL path. Versioning; writes only from the pipeline role. |
| `raw` | `ctgov/<yyyy>/<mm>/<dd>/<runId>.json`, `staging/<runId>/` | Not served. Versioning; downloads move to Glacier Instant Retrieval after 90 days and expire after 2 years; staging expires after 7 days. |

All buckets: Block Public Access on, SSE-S3 encryption, bucket policy denying non-TLS requests
(`aws:SecureTransport = false`), and a lifecycle rule that deletes noncurrent versions after 30 days
and removes expired delete markers. That rule only touches overwritten or deleted files, never live
ones, so deleted snapshots and assets don't pile up as hidden versions.

Each daily run publishes a new snapshot, because the snapshot ID includes the fetch date and the
"Data as of" date and time-based caveats change daily anyway. Cleanup is done by the pipeline, not an
age-based lifecycle rule on current files, because such a rule would delete the live snapshot if the
pipeline stopped for a month. The cleanup step deletes snapshots older than 30 days that the current and the last 10
manifests don't reference, so a rollback target is never removed.

## Content updates

### Data refresh (automated, daily)

A Step Functions Standard workflow, started by EventBridge Scheduler at 06:00 UTC:

1. **Fetch.** Page through the API (same query, start-date rule and field list as
   `pipeline/source.ts`), retrying 429/5xx/timeouts with exponential backoff and honoring
   `Retry-After`. Save the raw response to the `raw` bucket.
2. **Build and validate.** Normalize every record and run the checks in `pipeline/snapshot.ts` and
   `pipeline/validate.ts`: download complete (as many studies as the registry's match count) and made
   with the current query, vocabulary complete, IDs unique, every coded value known. Records without an NCT ID or title are rejected; more than 5%
   rejected fails the run. Unknown phases or statuses are kept but flagged. The result is staged in
   `raw/staging/<runId>/`, because Step Functions can only pass 256 KB between steps.
3. **Circuit breaker** (in the `build` Lambda, which can read the live manifest and list file).
   If the trial count moves by more than 20%, more than a quarter of the trials in both snapshots
   change status group, or the share of trials with `UNRECOGNIZED_VALUE` rises by more than 10
   points, pause on a task-token step and notify SNS with a link to the execution. An operator
   approves or rejects with `SendTaskSuccess` / `SendTaskFailure`, using the task token from the
   notification. The wait times out after 24 hours and fails the run with an alert.
4. **No-op check** (also in `build`). If the new snapshot ID equals the live one (a same-day rerun of
   the same download), stop. Runs are idempotent.
5. **Publish snapshot.** Upload `snapshots/<id>/*` (list file, vocabulary and one record per trial)
   with `If-None-Match: *`, so a published snapshot can never be overwritten. A file that already
   exists with the same content (matching ETag) counts as uploaded, so a rerun after a crash finishes
   the upload instead of failing.
6. **Verify.** Read the list file back, check that the snapshot ID and trial count match, and list
   `records/` to confirm one file per trial.
7. **Switch the pointer.** If the live manifest's `dataAsOf` is newer than this run's (an old paused
   run approved after a later one published), stop with an alert instead. Otherwise copy the current
   manifest to `manifests/<timestamp>.json`, then write the new `manifest.json`. A single S3 PUT is atomic, so readers see either the old or the new
   manifest, and both point at complete snapshots.
8. **Invalidate** `/data/manifest.json` only (one path).
9. **Clean up** (in `publish`). Delete snapshots older than 30 days that the current and last 10
   manifests don't reference (see Storage).
10. **Report.** Emit metrics (trials, rejected, flagged, duration) and send success or failure to SNS.

Locally, `npm run data:fetch` is step 1, and `npm run data:build` covers steps 2, 5 and 7 against
the `public/data` folder: it validates, writes the snapshot files, then writes the manifest last.
The circuit breaker, conditional writes, read-back check and manifest history exist only in the
AWS design.

### Pipeline code, glossary and labels (human edits)

The Lambdas bundle `pipeline/` and `data/vocabulary.json` at deploy time, so a change to either only
reaches production through a deploy. `data/vocabulary.json` lives in Git, and a pull request runs the
tests, including vocabulary validation. On release (every merge for staging, a tagged release for
production), CI:

1. Runs `cdk deploy` for the pipeline stack with the deploy role (see Permissions), publishing the new
   Lambda code and vocabulary.
2. Starts the state machine with the site role and `rebuildFromLatestRaw: true`, which skips the
   download and publishes a new snapshot with the new code and labels. A release that changes
   `pipeline/source.ts` (query, fields or paging) starts it with `rebuildFromLatestRaw: false`
   instead, so it gets a fresh download; `build` also refuses a stored download made with a
   different request.

Labels and data therefore always change together, and a rebuild never runs old code.

### Frontend releases

GitHub Actions on each release (`main` for staging, a release tag for production): `npm ci`, lint,
type-check, tests, `data:check`, build. Then upload
`assets/` and `favicon.svg` first, `index.html` last, and invalidate `/` and `/index.html` (CloudFront caches the root
path separately). The `data/` folder in `dist/` is
left out of the upload (`--exclude 'data/*'`); production data comes only from the pipeline. The build is also kept as a
release artifact for rollback. After the invalidation, a headless-browser smoke test loads the live
site and checks that the chart shows the manifest's trial count; if it fails, CI redeploys the
previous artifact and alerts. Pull requests run the checks only; they have no AWS role. A release
that changes `schemaVersion` follows "Schema changes" below instead of shipping both sides at once.

### Schema changes

The app refuses a manifest whose `schemaVersion` it doesn't know and asks the reader to reload.
For a breaking change: release a frontend that reads both versions, then let the pipeline publish
the new version, then remove the old reader. A release that changes the selection rule can move the
trial count past the circuit breaker's 20%; if it does, an operator approves that run.

### Rollback

- Data: run the `rollback` state machine with a snapshot ID. It invokes the publish Lambda in
  rollback mode, which rewrites `manifest.json` from `manifests/` history and invalidates it. Takes
  about a minute. It refuses a snapshot whose `schemaVersion` differs from the live manifest's.
  It also disables the daily schedule, so the next run can't republish the same bad data. The
  release with the fix re-enables it (`cdk deploy` restores the schedule as defined in the stack);
  until then the 26-hour "no successful run" alarm fires as a reminder.
- Frontend: redeploy the previous release artifact.

## Permissions

Least-privilege IAM roles, no long-lived access keys anywhere. Resources are written as
`<bucket>/<key prefix>`:

| Principal | Allowed | Not allowed |
|---|---|---|
| CloudFront (OAC) | `s3:GetObject` and `s3:ListBucket` on the site and content buckets, condition `AWS:SourceArn` = this distribution | Anything else; buckets are otherwise private. |
| Lambda `fetch` | `s3:PutObject` on `raw/ctgov/*` | Reading or writing site or content buckets. Runs outside a VPC, so no NAT gateway is needed for the public API. |
| Lambda `build` | `s3:ListBucket` on `raw` with `s3:prefix` limited to `ctgov/` (to find the newest download for a rebuild); `s3:GetObject` on `raw/*`, `content/data/manifest.json` and `content/data/snapshots/*` (to compare with the live snapshot); `s3:PutObject` on `raw/staging/*` | Writes to the content bucket; any access to the site bucket. |
| Lambda `publish` (also rollback and cleanup) | `s3:GetObject` on `raw/staging/*` and `content/data/*`; `s3:ListBucket` on `content` with `s3:prefix` limited to `data/snapshots/` and `data/manifests/`; `s3:PutObject` on `content/data/snapshots/*`, `content/data/manifest.json`, `content/data/manifests/*`; `s3:DeleteObject` on `content/data/snapshots/*`; `cloudfront:CreateInvalidation` on this distribution | The site bucket; any writes to the raw bucket. |
| EventBridge Scheduler | `states:StartExecution` on the pipeline state machine | Anything else. |
| Step Functions (pipeline and rollback) | `lambda:InvokeFunction` on the three functions; `sns:Publish` on the alerts topic; rollback only: `scheduler:UpdateSchedule` on the pipeline schedule and `iam:PassRole` on the scheduler's role (to disable the schedule) | — |
| GitHub Actions site role (OIDC) | Trust limited to `repo:<org>/<repo>:environment:production`, a GitHub environment that only release tags can use; `s3:PutObject`/`s3:DeleteObject`/`s3:ListBucket` on `site`; `cloudfront:CreateInvalidation`; `states:StartExecution` on the pipeline | Content bucket writes; changing Lambda code. Staging has its own role trusting `ref:refs/heads/main`. |
| GitHub Actions deploy role (OIDC) | Same `production` environment trust; `sts:AssumeRole` on the account's CDK bootstrap deploy and file-publishing roles, which update the pipeline stack (Lambda code, state machine, schedule) through CloudFormation | Direct S3 writes to the site or content buckets. Staging has its own role trusting `ref:refs/heads/main`. |
| People (IAM Identity Center) | Read-only by default; operators may `states:StartExecution` (rerun, rollback) and `states:SendTaskSuccess`/`SendTaskFailure` (approve or reject a paused run) | Direct S3 writes to production. A break-glass admin role with CloudTrail alerts on use. |

Also: CloudTrail with S3 data events on the content bucket (who changed the manifest), S3 and
CloudFront access logs to a separate log bucket, and an AWS Budgets alarm. The source API needs no
credentials; if one is needed later it goes in Secrets Manager.

## Failure handling

| Failure | How we notice | What readers see | Response |
|---|---|---|---|
| ClinicalTrials.gov down or rate-limiting | Retries run out; `ExecutionsFailed` alarm | The last good snapshot | The next scheduled run retries. |
| Source format changes | Validation fails, or `UNRECOGNIZED_VALUE` flags rise (alarm) | The last good snapshot, or new values shown as "not reported" | Fix `normalize.ts` or the vocabulary; releasing the fix deploys the pipeline and rebuilds. |
| Crash halfway through publishing | Run fails | Nothing: the manifest is written last | Redrive the execution, which reuses the staged build and skips files already uploaded. A fresh run may publish a new snapshot instead; cleanup removes the partial one. |
| Bad data got through | Reader report or spot check | Wrong data until rollback | Roll back the manifest (about a minute); rollback also pauses the schedule until the fix ships. |
| Pipeline stops running | No successful run in 26 hours (alarm) | Aging data, clearly dated | Check the scheduler and state machine. |
| Bad frontend deploy | CI gates; post-deploy smoke test (a broken bundle still returns 200, so no 5xx alarm) | Broken page for a few minutes | CI redeploys the previous build automatically. |

A regional S3 outage only affects requests that miss the CloudFront cache. Cross-region replication
with an origin group would cover it, but isn't worth the cost at this size.

## Observability

- CloudWatch dashboard: last publish time, trials published, rejected and flagged counts, run
  duration, CloudFront requests, 4xx/5xx rate and cache hit ratio.
- Alarms to SNS: run failed, no successful run in 26 hours, flagged values up more than 10 points, 5xx
  rate above 1%, budget threshold.
- Structured JSON logs with the run ID, snapshot ID and counts, so one execution can be traced end to end.

## Environments and infrastructure as code

AWS CDK (TypeScript, matching the app) with one stack per environment, `staging` and `production`
in separate accounts. Staging gets every merge and a scheduled pipeline pointing at its own buckets.
Production gets tagged releases.

## Rough cost

At low traffic this fits mostly within free tiers: CloudFront (1 TB/month free), a few hundred
Lambda and Step Functions invocations per month, and in S3 about 300 MB of snapshots (30 days of
~4.4 MB live, plus up to 30 days of deleted ones kept as noncurrent versions) plus ~15,000 PUTs a month (one file per trial per run). Raw downloads (~5 MB a day) add
about 150 MB a month, leveling off near 3.5 GB after the 2-year expiry, mostly in Glacier Instant
Retrieval. Expect under $10 a
month, dominated by WAF (about $5 base + $1 per rule) and Route 53 ($0.50 per hosted zone). Dropping
WAF is the first saving if cost matters more than abuse protection.
