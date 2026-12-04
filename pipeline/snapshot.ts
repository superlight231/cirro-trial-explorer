import { createHash } from 'node:crypto'
import { RECORD_ONLY_FIELDS, SCHEMA_VERSION } from '../src/data/types.ts'
import type { Manifest, Trial, TrialListItem, TrialsFile, Vocabulary } from '../src/data/types.ts'
import { normalizeStudy } from './normalize.ts'
import type { RawStudy } from './normalize.ts'
import { SOURCE, SOURCE_QUERY, SOURCE_SEARCH_URL, sourceRequestUrl } from './source.ts'
import { validateTrials, validateVocabulary } from './validate.ts'

/** A raw API download, stored unchanged so every build can be reproduced. */
export interface RawSnapshot {
  fetchedAt: string
  request: string
  totalCount: number | null
  studies: RawStudy[]
}

/** Every file one snapshot publishes, plus records that were left out. */
export interface BuiltSnapshot {
  manifest: Manifest
  trialsFile: TrialsFile
  vocabulary: Vocabulary
  records: Trial[]
  rejected: { id: string | null; reason: string }[]
}

/** Above this share of rejected records, the build fails instead of publishing a thin snapshot. */
const MAX_REJECTED_SHARE = 0.05

/**
 * Drops the fields only the trial page reads.
 * @param trial - Full trial record
 * @returns The trial as listed in `trials.json`
 */
function toListItem(trial: Trial): TrialListItem {
  const item: Partial<Trial> = { ...trial }
  for (const field of RECORD_ONLY_FIELDS) delete item[field]
  return item as TrialListItem
}

/**
 * Normalizes and validates a raw download into a publishable snapshot.
 * Output depends only on the inputs, so rebuilding unchanged data gives identical files.
 * @param raw - Stored API download
 * @param vocabulary - Hand-written vocabulary
 * @returns The snapshot files and rejected records
 * @throws When the download used another query or is incomplete, the vocabulary or trials fail validation, or too many records are rejected
 */
export function buildSnapshot(raw: RawSnapshot, vocabulary: Vocabulary): BuiltSnapshot {
  const vocabularyErrors = validateVocabulary(vocabulary)
  if (vocabularyErrors.length) throw new Error(`Invalid vocabulary:\n${vocabularyErrors.join('\n')}`)
  if (raw.request !== sourceRequestUrl().toString()) {
    throw new Error('Download was made with a different query than pipeline/source.ts; run `npm run data:fetch` again')
  }
  if (raw.studies.length === 0) throw new Error('Raw snapshot has no studies')
  if (raw.totalCount !== null && raw.studies.length !== raw.totalCount) {
    throw new Error(`Download has ${raw.studies.length} of ${raw.totalCount} matching studies; refusing to publish a partial set`)
  }

  const dataAsOf = raw.fetchedAt.slice(0, 10)
  const trials: Trial[] = []
  const rejected: BuiltSnapshot['rejected'] = []
  for (const study of raw.studies) {
    const result = normalizeStudy(study, { vocabulary, dataAsOf })
    if (result.ok) trials.push(result.trial)
    else rejected.push({ id: result.id, reason: result.reason })
  }
  if (rejected.length / raw.studies.length > MAX_REJECTED_SHARE) {
    throw new Error(`${rejected.length} of ${raw.studies.length} records rejected; refusing to publish`)
  }
  const trialErrors = validateTrials(trials, vocabulary)
  if (trialErrors.length) throw new Error(`Invalid trials:\n${trialErrors.join('\n')}`)

  const source = { name: SOURCE.name, query: SOURCE_QUERY, url: SOURCE_SEARCH_URL }
  const hash = createHash('sha256')
    .update(JSON.stringify({ schemaVersion: SCHEMA_VERSION, dataAsOf, source, trials, vocabulary }))
    .digest('hex')
    .slice(0, 8)
  const snapshotId = `${dataAsOf}-${hash}`

  return {
    manifest: {
      schemaVersion: SCHEMA_VERSION,
      snapshotId,
      dataAsOf,
      trialCount: trials.length,
      files: {
        trials: `snapshots/${snapshotId}/trials.json`,
        vocabulary: `snapshots/${snapshotId}/vocabulary.json`,
        records: `snapshots/${snapshotId}/records/`,
      },
    },
    trialsFile: { schemaVersion: SCHEMA_VERSION, snapshotId, dataAsOf, source, trials: trials.map(toListItem) },
    vocabulary,
    records: trials,
    rejected,
  }
}
