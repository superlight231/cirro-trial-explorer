import { createContext, useContext } from 'react'
import { humanize } from './format.ts'
import type { PhaseEntry, StatusEntry, StatusGroupEntry, VocabEntry, Vocabulary } from './types.ts'

/** Key-based access to vocabulary entries, with a readable fallback for unknown keys. */
export interface Lookup {
  vocabulary: Vocabulary
  phase: (key: string) => PhaseEntry
  status: (key: string) => StatusEntry
  statusGroup: (key: string) => StatusGroupEntry
  studyType: (key: string) => VocabEntry
  sponsorClass: (key: string) => VocabEntry
  dataNote: (key: string) => VocabEntry
  term: (key: string) => VocabEntry
}

/**
 * Builds a key lookup for one list of entries.
 * @param entries - Vocabulary entries
 * @param fallback - Entry to return for an unknown key
 * @returns Lookup function
 */
function byKey<T extends VocabEntry>(entries: T[], fallback: (key: string) => T) {
  const map = new Map(entries.map((e) => [e.key, e]))
  return (key: string) => map.get(key) ?? fallback(key)
}

/**
 * Creates lookups for every vocabulary list.
 * @param vocabulary - Published vocabulary
 * @returns Lookup helpers
 */
export function createLookup(vocabulary: Vocabulary): Lookup {
  const plain = (key: string): VocabEntry => ({ key, label: humanize(key), description: '' })
  return {
    vocabulary,
    phase: byKey(vocabulary.phases, (key) => ({ ...plain(key), short: humanize(key) })),
    status: byKey(vocabulary.statuses, (key) => ({ ...plain(key), group: 'UNKNOWN' })),
    statusGroup: byKey(vocabulary.statusGroups, (key) => ({ ...plain(key), short: humanize(key) })),
    studyType: byKey(vocabulary.studyTypes, plain),
    sponsorClass: byKey(vocabulary.sponsorClasses, plain),
    dataNote: byKey(vocabulary.dataNotes, plain),
    term: byKey(vocabulary.terms, plain),
  }
}

/** Provides the loaded snapshot's vocabulary lookup to every component. */
export const VocabularyContext = createContext<Lookup | null>(null)

/**
 * Reads the vocabulary lookup provided by the app.
 * @returns Lookup helpers
 */
export function useVocabulary(): Lookup {
  const lookup = useContext(VocabularyContext)
  if (!lookup) throw new Error('useVocabulary needs a VocabularyContext provider')
  return lookup
}
