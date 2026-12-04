/** Bumped when the published file layout changes in a way old clients can't read. */
export const SCHEMA_VERSION = 1

/** Data-quality flags the pipeline can attach to a trial. */
export const DATA_NOTE_KEYS = [
  'ENROLLMENT_MISSING',
  'PHASE_NOT_REPORTED',
  'SUMMARY_MISSING',
  'NO_LOCATIONS',
  'STATUS_NOT_VERIFIED',
  'OVERDUE_ESTIMATE',
  'UNRECOGNIZED_VALUE',
] as const

/** One data-quality flag. */
export type DataNoteKey = (typeof DATA_NOTE_KEYS)[number]

/** A registry date that may only have month precision (`YYYY-MM` or `YYYY-MM-DD`). */
export interface TrialDate {
  date: string
  estimated: boolean
}

/** One normalized clinical trial record. */
export interface Trial {
  id: string
  url: string
  title: string
  officialTitle: string | null
  acronym: string | null
  status: string
  phase: string
  studyType: string
  conditions: string[]
  keywords: string[]
  interventions: { type: string | null; name: string }[]
  sponsor: { name: string | null; class: string | null }
  enrollment: { count: number | null; estimated: boolean }
  dates: {
    start: TrialDate | null
    primaryCompletion: TrialDate | null
    completion: TrialDate | null
    firstPosted: string | null
    lastUpdated: string | null
    statusVerified: string | null
  }
  whyStopped: string | null
  summary: string | null
  description: string | null
  eligibility: {
    sex: string | null
    /** As written in the registry, e.g. "18 Years" or "36 Months". */
    minAge: string | null
    maxAge: string | null
    healthyVolunteers: boolean | null
    criteria: string | null
  }
  primaryOutcomes: { measure: string; timeFrame: string | null }[]
  locations: { siteCount: number; countries: string[] }
  hasResults: boolean
  notes: DataNoteKey[]
}

/** Fields only the trial page reads. They hold most of the text, so the list file leaves them out. */
export const RECORD_ONLY_FIELDS = ['summary', 'description', 'whyStopped', 'eligibility', 'primaryOutcomes'] as const

/** A trial as listed in `trials.json`: everything the chart, search and list need. */
export type TrialListItem = Omit<Trial, (typeof RECORD_ONLY_FIELDS)[number]>

/** A labelled, explained value from the vocabulary file. */
export interface VocabEntry {
  key: string
  label: string
  description: string
}

/** A trial phase, with a short label for tight spaces such as chart rows. */
export interface PhaseEntry extends VocabEntry {
  short: string
}

/** A registry status and the reader-facing group it belongs to. */
export interface StatusEntry extends VocabEntry {
  group: string
}

/** A status group, with a short label for chart columns. */
export interface StatusGroupEntry extends VocabEntry {
  short: string
}

/** Hand-written labels and plain-language explanations for every coded value. */
export interface Vocabulary {
  phases: PhaseEntry[]
  statusGroups: StatusGroupEntry[]
  statuses: StatusEntry[]
  studyTypes: VocabEntry[]
  sponsorClasses: VocabEntry[]
  dataNotes: VocabEntry[]
  terms: VocabEntry[]
}

/** Contents of one immutable snapshot's `trials.json`. */
export interface TrialsFile {
  schemaVersion: number
  snapshotId: string
  dataAsOf: string
  source: { name: string; query: string; url: string }
  trials: TrialListItem[]
}

/** The small, frequently re-fetched pointer to the current snapshot. */
export interface Manifest {
  schemaVersion: number
  snapshotId: string
  dataAsOf: string
  trialCount: number
  /** `records` is a folder holding one full `Trial` per file, named `<NCT number>.json`. */
  files: { trials: string; vocabulary: string; records: string }
}
