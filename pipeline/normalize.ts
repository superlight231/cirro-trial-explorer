import { isBefore } from '../src/data/format.ts'
import { DATA_NOTE_KEYS } from '../src/data/types.ts'
import type { DataNoteKey, Trial, TrialDate, Vocabulary } from '../src/data/types.ts'

/** A registry date and whether it is actual or estimated. */
interface RawDateStruct {
  date?: string
  type?: string
}

/** The subset of a ClinicalTrials.gov API v2 study the pipeline reads. Every field may be missing. */
export interface RawStudy {
  hasResults?: boolean
  protocolSection?: {
    identificationModule?: { nctId?: string; briefTitle?: string; officialTitle?: string; acronym?: string }
    statusModule?: {
      overallStatus?: string
      statusVerifiedDate?: string
      whyStopped?: string
      startDateStruct?: RawDateStruct
      primaryCompletionDateStruct?: RawDateStruct
      completionDateStruct?: RawDateStruct
      studyFirstPostDateStruct?: RawDateStruct
      lastUpdatePostDateStruct?: RawDateStruct
    }
    sponsorCollaboratorsModule?: { leadSponsor?: { name?: string; class?: string } }
    descriptionModule?: { briefSummary?: string; detailedDescription?: string }
    conditionsModule?: { conditions?: string[]; keywords?: string[] }
    designModule?: { studyType?: string; phases?: string[]; enrollmentInfo?: { count?: number; type?: string } }
    armsInterventionsModule?: { interventions?: { type?: string; name?: string }[] }
    outcomesModule?: { primaryOutcomes?: { measure?: string; timeFrame?: string }[] }
    eligibilityModule?: {
      eligibilityCriteria?: string
      healthyVolunteers?: boolean
      sex?: string
      minimumAge?: string
      maximumAge?: string
    }
    contactsLocationsModule?: { locations?: { facility?: string; country?: string }[] }
  }
}

/** Shared inputs for normalizing every study in one snapshot. */
export interface NormalizeContext {
  vocabulary: Vocabulary
  /** Snapshot date (`YYYY-MM-DD`) used to judge whether dates are overdue or stale. */
  dataAsOf: string
}

/** Outcome of normalizing one raw study: a trial, or the reason it was rejected. */
export type NormalizeResult = { ok: true; trial: Trial } | { ok: false; id: string | null; reason: string }

const PARTIAL_DATE = /^\d{4}-\d{2}(-\d{2})?$/
const NCT_ID = /^NCT\d{8}$/
const STILL_RUNNING_GROUPS = new Set(['OPEN', 'UPCOMING', 'ONGOING'])

const NAMED_ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", nbsp: ' ' }
const ENTITY = /&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/gi

/**
 * Decodes HTML entities sponsors typed into registry text, including double-encoded ones like `&amp;lt;`.
 * @param text - Registry text
 * @returns Text with known entities decoded
 */
function decodeEntities(text: string): string {
  for (let i = 0; i < 3; i++) {
    const next = text.replace(ENTITY, (entity, dec?: string, hex?: string, name?: string) => {
      if (dec || hex) return String.fromCodePoint(parseInt(dec ?? hex!, dec ? 10 : 16))
      return NAMED_ENTITIES[name!.toLowerCase()] ?? entity
    })
    if (next === text) break
    text = next
  }
  return text
}

/**
 * Removes the registry's Markdown escapes (`\>`, `\[`), bold markers, HTML entities and stray whitespace.
 * @param value - Raw registry text
 * @returns Cleaned text, or null when nothing readable is left
 */
export function cleanText(value: string | undefined): string | null {
  if (!value) return null
  const text = decodeEntities(value)
    .replace(/\\([\\`*_{}[\]()#+\-.!<>~&=|^])/g, '$1')
    .replace(/\*\*([^\s*](?:[^*\n]*[^\s*])?)\*\*/g, '$1')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return text || null
}

/**
 * Converts a registry date struct, rejecting malformed dates.
 * @param struct - Raw date and its ACTUAL/ESTIMATED type
 * @returns The date with month or day precision, or null
 */
export function toTrialDate(struct: RawDateStruct | undefined): TrialDate | null {
  const date = struct?.date?.trim()
  if (!date || !PARTIAL_DATE.test(date)) return null
  return { date, estimated: struct?.type === 'ESTIMATED' }
}

/**
 * Maps the registry's phase list to one vocabulary key.
 * @param phases - Raw phases, e.g. `["PHASE1", "PHASE2"]`
 * @param studyType - Normalized study type
 * @param knownPhases - Phase keys in the vocabulary
 * @returns The phase key and whether the raw value was unrecognized
 */
export function toPhase(
  phases: string[] | undefined,
  studyType: string,
  knownPhases: Set<string>,
): { phase: string; unrecognized: boolean } {
  const values = (phases ?? []).filter(Boolean)
  if (values.length === 0) {
    const phase = studyType === 'OBSERVATIONAL' ? 'OBSERVATIONAL' : studyType === 'EXPANDED_ACCESS' ? 'NA' : 'NOT_REPORTED'
    return { phase, unrecognized: false }
  }
  const key = values.join('_')
  return knownPhases.has(key) ? { phase: key, unrecognized: false } : { phase: 'NOT_REPORTED', unrecognized: true }
}

/**
 * Returns the `YYYY-MM` month twelve months before a snapshot date.
 * @param asOf - Snapshot date, `YYYY-MM-DD`
 * @returns The month a year earlier
 */
function monthAYearBefore(asOf: string): string {
  return `${Number(asOf.slice(0, 4)) - 1}${asOf.slice(4, 7)}`
}

/**
 * Trims values and drops blanks and duplicates.
 * @param values - Raw values
 * @returns Cleaned values in first-seen order
 */
function uniqueStrings(values: (string | undefined)[] | undefined): string[] {
  const seen = new Set<string>()
  for (const value of values ?? []) {
    const text = value?.trim()
    if (text) seen.add(text)
  }
  return [...seen]
}

/**
 * Cleans interventions and drops repeats, since registry entries that differ only by arm or dose look identical here.
 * @param values - Raw interventions
 * @returns Interventions with a name, each type and name once
 */
function uniqueInterventions(values: { type?: string; name?: string }[] | undefined): Trial['interventions'] {
  const seen = new Map<string, Trial['interventions'][number]>()
  for (const value of values ?? []) {
    const name = cleanText(value.name)
    const type = value.type ?? null
    const key = `${type}|${name?.toLowerCase()}`
    if (name && !seen.has(key)) seen.set(key, { type, name })
  }
  return [...seen.values()]
}

/**
 * Normalizes one raw registry study into the explorer's record shape.
 * @param raw - Study from the ClinicalTrials.gov API
 * @param context - Vocabulary and snapshot date
 * @returns The trial, or a rejection reason when it lacks an ID or title
 */
export function normalizeStudy(raw: RawStudy, context: NormalizeContext): NormalizeResult {
  const { vocabulary, dataAsOf } = context
  const p = raw.protocolSection ?? {}
  const id = p.identificationModule?.nctId?.trim() ?? null
  if (!id || !NCT_ID.test(id)) return { ok: false, id, reason: 'missing or malformed NCT number' }
  const title = cleanText(p.identificationModule?.briefTitle)
  if (!title) return { ok: false, id, reason: 'missing title' }

  const notes = new Set<DataNoteKey>()
  const status = p.statusModule ?? {}
  const design = p.designModule ?? {}

  const studyTypes = new Set(vocabulary.studyTypes.map((t) => t.key))
  let studyType = design.studyType ?? 'NOT_REPORTED'
  if (studyType === 'NOT_REPORTED' || !studyTypes.has(studyType)) {
    notes.add('UNRECOGNIZED_VALUE')
    studyType = 'NOT_REPORTED'
  }

  const statusGroups = new Map(vocabulary.statuses.map((s) => [s.key, s.group]))
  let overallStatus = status.overallStatus ?? 'NOT_REPORTED'
  if (overallStatus === 'NOT_REPORTED' || !statusGroups.has(overallStatus)) {
    notes.add('UNRECOGNIZED_VALUE')
    overallStatus = 'NOT_REPORTED'
  }

  const { phase, unrecognized } = toPhase(design.phases, studyType, new Set(vocabulary.phases.map((x) => x.key)))
  if (unrecognized) notes.add('UNRECOGNIZED_VALUE')
  if (phase === 'NOT_REPORTED') notes.add('PHASE_NOT_REPORTED')

  const rawCount = design.enrollmentInfo?.count
  const enrollmentCount = typeof rawCount === 'number' && Number.isFinite(rawCount) && rawCount >= 0 ? rawCount : null
  if (enrollmentCount === null) notes.add('ENROLLMENT_MISSING')

  const summary = cleanText(p.descriptionModule?.briefSummary)
  if (!summary) notes.add('SUMMARY_MISSING')

  const locations = p.contactsLocationsModule?.locations ?? []
  if (locations.length === 0) notes.add('NO_LOCATIONS')

  const dates = {
    start: toTrialDate(status.startDateStruct),
    primaryCompletion: toTrialDate(status.primaryCompletionDateStruct),
    completion: toTrialDate(status.completionDateStruct),
    firstPosted: toTrialDate(status.studyFirstPostDateStruct)?.date ?? null,
    lastUpdated: toTrialDate(status.lastUpdatePostDateStruct)?.date ?? null,
    statusVerified: status.statusVerifiedDate && PARTIAL_DATE.test(status.statusVerifiedDate) ? status.statusVerifiedDate : null,
  }

  const stillRunning = STILL_RUNNING_GROUPS.has(statusGroups.get(overallStatus) ?? '')
  if (stillRunning && dates.statusVerified && dates.statusVerified.slice(0, 7) < monthAYearBefore(dataAsOf)) {
    notes.add('STATUS_NOT_VERIFIED')
  }
  const overdue = (d: TrialDate | null) => d !== null && d.estimated && isBefore(d.date, dataAsOf)
  if (stillRunning && [dates.start, dates.primaryCompletion, dates.completion].some(overdue)) {
    notes.add('OVERDUE_ESTIMATE')
  }

  const eligibility = p.eligibilityModule ?? {}
  const healthyVolunteers = eligibility.healthyVolunteers
  const sponsor = p.sponsorCollaboratorsModule?.leadSponsor
  const rawClass = sponsor?.class
  const sponsorClass = rawClass && vocabulary.sponsorClasses.some((c) => c.key === rawClass) ? rawClass : null
  if (rawClass && !sponsorClass) notes.add('UNRECOGNIZED_VALUE')

  const trial: Trial = {
    id,
    url: `https://clinicaltrials.gov/study/${id}`,
    title,
    officialTitle: cleanText(p.identificationModule?.officialTitle),
    acronym: cleanText(p.identificationModule?.acronym),
    status: overallStatus,
    phase,
    studyType,
    conditions: uniqueStrings(p.conditionsModule?.conditions),
    keywords: uniqueStrings(p.conditionsModule?.keywords),
    interventions: uniqueInterventions(p.armsInterventionsModule?.interventions),
    sponsor: { name: cleanText(sponsor?.name), class: sponsorClass },
    enrollment: { count: enrollmentCount, estimated: design.enrollmentInfo?.type === 'ESTIMATED' },
    dates,
    whyStopped: cleanText(status.whyStopped),
    summary,
    description: cleanText(p.descriptionModule?.detailedDescription),
    eligibility: {
      sex: eligibility.sex ?? null,
      minAge: cleanText(eligibility.minimumAge),
      maxAge: cleanText(eligibility.maximumAge),
      healthyVolunteers: typeof healthyVolunteers === 'boolean' ? healthyVolunteers : null,
      criteria: cleanText(eligibility.eligibilityCriteria),
    },
    primaryOutcomes: (p.outcomesModule?.primaryOutcomes ?? []).flatMap((o) => {
      const measure = cleanText(o.measure)
      return measure ? [{ measure, timeFrame: cleanText(o.timeFrame) }] : []
    }),
    locations: {
      siteCount: locations.length,
      countries: uniqueStrings(locations.map((l) => l.country)).sort(),
    },
    hasResults: raw.hasResults === true,
    notes: DATA_NOTE_KEYS.filter((key) => notes.has(key)),
  }
  return { ok: true, trial }
}
