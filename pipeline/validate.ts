import { DATA_NOTE_KEYS } from '../src/data/types.ts'
import type { Trial, Vocabulary } from '../src/data/types.ts'

const PARTIAL_DATE = /^\d{4}-\d{2}(-\d{2})?$/

/**
 * Checks the hand-written vocabulary covers every key the pipeline and UI rely on.
 * @param vocabulary - Parsed `vocabulary.json`
 * @returns Problems found; empty when valid
 */
export function validateVocabulary(vocabulary: Vocabulary): string[] {
  const errors: string[] = []
  const lists = Object.entries(vocabulary) as [string, { key: string; label: string; description: string }[]][]
  for (const [name, entries] of lists) {
    const keys = entries.map((e) => e.key)
    const duplicate = keys.find((key, i) => keys.indexOf(key) !== i)
    if (duplicate) errors.push(`vocabulary.${name} has duplicate key ${duplicate}`)
    for (const entry of entries) {
      if (!entry.label || !entry.description) errors.push(`vocabulary.${name}.${entry.key} needs a label and description`)
    }
  }
  const groups = new Set(vocabulary.statusGroups.map((g) => g.key))
  for (const status of vocabulary.statuses) {
    if (!groups.has(status.group)) errors.push(`status ${status.key} points to unknown group ${status.group}`)
  }
  const required: [string, { key: string }[], string[]][] = [
    ['phases', vocabulary.phases, ['NA', 'NOT_REPORTED', 'OBSERVATIONAL']],
    ['statusGroups', vocabulary.statusGroups, ['OPEN', 'UPCOMING', 'ONGOING', 'STOPPED']],
    ['statuses', vocabulary.statuses, ['NOT_REPORTED', 'NOT_YET_RECRUITING']],
    ['studyTypes', vocabulary.studyTypes, ['INTERVENTIONAL', 'NOT_REPORTED']],
    ['dataNotes', vocabulary.dataNotes, [...DATA_NOTE_KEYS]],
  ]
  for (const [name, entries, keys] of required) {
    const present = new Set(entries.map((e) => e.key))
    for (const key of keys) if (!present.has(key)) errors.push(`vocabulary.${name} is missing ${key}`)
  }
  return errors
}

/**
 * Checks normalized trials are unique and only use coded values the vocabulary explains.
 * @param trials - Normalized trials
 * @param vocabulary - Vocabulary published with them
 * @returns Problems found; empty when valid
 */
export function validateTrials(trials: Trial[], vocabulary: Vocabulary): string[] {
  const errors: string[] = []
  const keys = (entries: { key: string }[]) => new Set(entries.map((e) => e.key))
  const phases = keys(vocabulary.phases)
  const statuses = keys(vocabulary.statuses)
  const studyTypes = keys(vocabulary.studyTypes)
  const sponsorClasses = keys(vocabulary.sponsorClasses)
  const notes = keys(vocabulary.dataNotes)
  const seen = new Set<string>()

  for (const trial of trials) {
    if (seen.has(trial.id)) errors.push(`${trial.id}: duplicate record`)
    seen.add(trial.id)
    if (!phases.has(trial.phase)) errors.push(`${trial.id}: unknown phase ${trial.phase}`)
    if (!statuses.has(trial.status)) errors.push(`${trial.id}: unknown status ${trial.status}`)
    if (!studyTypes.has(trial.studyType)) errors.push(`${trial.id}: unknown study type ${trial.studyType}`)
    if (trial.sponsor.class && !sponsorClasses.has(trial.sponsor.class)) {
      errors.push(`${trial.id}: unknown sponsor class ${trial.sponsor.class}`)
    }
    for (const note of trial.notes) if (!notes.has(note)) errors.push(`${trial.id}: unknown data note ${note}`)
    for (const [name, value] of Object.entries(trial.dates)) {
      const date = typeof value === 'string' ? value : value?.date
      if (date && !PARTIAL_DATE.test(date)) errors.push(`${trial.id}: malformed ${name} date ${date}`)
    }
  }
  return errors
}
