import vocabularyJson from '../../data/vocabulary.json'
import { SCHEMA_VERSION } from '../data/types.ts'
import type { Manifest, Trial, TrialsFile, Vocabulary } from '../data/types.ts'

/** The real vocabulary, so tests use the same labels readers see. */
export const vocabulary = vocabularyJson as Vocabulary

/**
 * Builds a complete trial with sensible defaults.
 * @param overrides - Fields to replace
 * @returns Trial
 */
export function makeTrial(overrides: Partial<Trial> & { id: string }): Trial {
  return {
    url: `https://clinicaltrials.gov/study/${overrides.id}`,
    title: `Trial ${overrides.id}`,
    officialTitle: null,
    acronym: null,
    status: 'COMPLETED',
    phase: 'PHASE2',
    studyType: 'INTERVENTIONAL',
    conditions: ['Glioblastoma'],
    keywords: [],
    interventions: [{ type: 'DRUG', name: 'Temozolomide' }],
    sponsor: { name: 'Example University', class: 'OTHER' },
    enrollment: { count: 40, estimated: false },
    dates: {
      start: { date: '2020-01-15', estimated: false },
      primaryCompletion: { date: '2023-06', estimated: false },
      completion: null,
      firstPosted: '2019-12-01',
      lastUpdated: '2024-01-10',
      statusVerified: '2024-01',
    },
    whyStopped: null,
    summary: 'A summary.',
    description: null,
    eligibility: {
      sex: 'ALL',
      minAge: '18 Years',
      maxAge: null,
      healthyVolunteers: false,
      criteria: null,
    },
    primaryOutcomes: [{ measure: 'Overall survival', timeFrame: '2 years' }],
    locations: { siteCount: 1, countries: ['France'] },
    hasResults: false,
    notes: [],
    ...overrides,
  }
}

/** Four trials covering open, stopped and unknown statuses and a data caveat. */
export const fixtureTrials: Trial[] = [
  makeTrial({
    id: 'NCT00000001',
    title: 'Vaccine study',
    status: 'RECRUITING',
    phase: 'PHASE1',
    dates: { ...makeTrial({ id: 'x' }).dates, primaryCompletion: { date: '2027-06', estimated: true } },
  }),
  makeTrial({ id: 'NCT00000002', title: 'Radiation dose study', status: 'RECRUITING', phase: 'PHASE2' }),
  makeTrial({ id: 'NCT00000003', title: 'Drug combination study', status: 'TERMINATED', whyStopped: 'Slow accrual' }),
  makeTrial({
    id: 'NCT00000004',
    title: 'Imaging cohort',
    status: 'UNKNOWN',
    phase: 'OBSERVATIONAL',
    studyType: 'OBSERVATIONAL',
    enrollment: { count: null, estimated: false },
    notes: ['ENROLLMENT_MISSING'],
  }),
]

/**
 * Builds a consistent manifest and trials file for the given trials.
 * @param trials - Trials to publish
 * @returns Manifest and trials file
 */
export function makeSnapshot(trials: Trial[] = fixtureTrials): { manifest: Manifest; trialsFile: TrialsFile } {
  const snapshotId = '2026-11-26-test'
  return {
    manifest: {
      schemaVersion: SCHEMA_VERSION,
      snapshotId,
      dataAsOf: '2026-11-26',
      trialCount: trials.length,
      files: {
        trials: `snapshots/${snapshotId}/trials.json`,
        vocabulary: `snapshots/${snapshotId}/vocabulary.json`,
        records: `snapshots/${snapshotId}/records/`,
      },
    },
    trialsFile: {
      schemaVersion: SCHEMA_VERSION,
      snapshotId,
      dataAsOf: '2026-11-26',
      source: { name: 'ClinicalTrials.gov', query: 'Test query', url: 'https://clinicaltrials.gov/' },
      trials,
    },
  }
}
