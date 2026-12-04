import { toTime } from './format.ts'
import type { TrialListItem } from './types.ts'
import type { Lookup } from './vocabulary.ts'

/** Sort options offered in the list, keyed by their URL value. */
export const SORTS = {
  updated: 'Recently updated',
  start: 'Latest start (incl. planned)',
  enrollment: 'Largest enrollment',
} as const

/** A list ordering. */
export type SortKey = keyof typeof SORTS

/** Everything that narrows or orders the trial list. Lives in the URL so views can be shared. */
export interface Filters {
  q: string
  phase: string | null
  group: string | null
  type: string | null
  note: string | null
  sort: SortKey
}

/**
 * Reads filters from URL parameters, ignoring unknown sort values.
 * @param params - URL search parameters
 * @returns Filters
 */
export function parseFilters(params: URLSearchParams): Filters {
  const sort = params.get('sort')
  return {
    q: params.get('q') ?? '',
    phase: params.get('phase'),
    group: params.get('status'),
    type: params.get('type'),
    note: params.get('caveat'),
    sort: sort && sort in SORTS ? (sort as SortKey) : 'updated',
  }
}

/**
 * Writes filters as URL parameters, leaving out defaults.
 * @param filters - Filters
 * @returns Query string without the leading `?`
 */
export function serializeFilters(filters: Filters): string {
  const params = new URLSearchParams()
  if (filters.q.trim()) params.set('q', filters.q)
  if (filters.phase) params.set('phase', filters.phase)
  if (filters.group) params.set('status', filters.group)
  if (filters.type) params.set('type', filters.type)
  if (filters.note) params.set('caveat', filters.note)
  if (filters.sort !== 'updated') params.set('sort', filters.sort)
  return params.toString()
}

/**
 * Checks a trial contains every word of the query in its titles, ID, conditions,
 * keywords, interventions, sponsor or site countries.
 * @param trial - Trial
 * @param query - Free-text query
 * @returns True when every word matches somewhere
 */
export function matchesQuery(trial: TrialListItem, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return true
  const haystack = [
    trial.id,
    trial.title,
    trial.officialTitle,
    trial.acronym,
    trial.sponsor.name,
    ...trial.conditions,
    ...trial.keywords,
    ...trial.interventions.map((i) => i.name),
    ...trial.locations.countries,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
  return words.every((word) => haystack.includes(word))
}

/**
 * Applies the filters in two steps. The chart counts `base` (search, type and caveat filters),
 * and the list shows `visible` (`base` narrowed to the selected phase and status group),
 * so a selected chart cell always shows the same number as the list.
 * @param trials - All trials
 * @param filters - Current filters
 * @param lookup - Vocabulary lookup for status groups
 * @returns Trials behind the chart and trials in the list
 */
export function filterTrials(trials: TrialListItem[], filters: Filters, lookup: Lookup) {
  const base = trials.filter(
    (t) =>
      (!filters.type || t.studyType === filters.type) &&
      (!filters.note || t.notes.includes(filters.note as TrialListItem['notes'][number])) &&
      matchesQuery(t, filters.q),
  )
  const visible = base.filter(
    (t) =>
      (!filters.phase || t.phase === filters.phase) &&
      (!filters.group || lookup.status(t.status).group === filters.group),
  )
  return { base, visible }
}

/**
 * Orders trials; records missing the sort value go last, ties keep registry order.
 * @param trials - Trials in registry order
 * @param sort - Ordering
 * @returns A new sorted array
 */
export function sortTrials(trials: TrialListItem[], sort: SortKey): TrialListItem[] {
  const value = (t: TrialListItem): number | null => {
    if (sort === 'updated') return t.dates.lastUpdated ? toTime(t.dates.lastUpdated) : null
    if (sort === 'start') return t.dates.start ? toTime(t.dates.start.date) : null
    return t.enrollment.count
  }
  return [...trials].sort((a, b) => {
    const va = value(a)
    const vb = value(b)
    if (va === null || vb === null) return va === vb ? 0 : va === null ? 1 : -1
    return vb - va
  })
}

/** Trial counts by phase and status group. */
export interface Matrix {
  cell: (phase: string, group: string) => number
  phaseTotal: (phase: string) => number
  groupTotal: (group: string) => number
  total: number
  max: number
}

/**
 * Counts trials per phase and status group.
 * @param trials - Trials to count
 * @param lookup - Vocabulary lookup for status groups
 * @returns Counts and totals
 */
export function countMatrix(trials: TrialListItem[], lookup: Lookup): Matrix {
  const cells = new Map<string, number>()
  const phases = new Map<string, number>()
  const groups = new Map<string, number>()
  const bump = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1)
  for (const trial of trials) {
    const group = lookup.status(trial.status).group
    bump(cells, `${trial.phase}|${group}`)
    bump(phases, trial.phase)
    bump(groups, group)
  }
  return {
    cell: (phase, group) => cells.get(`${phase}|${group}`) ?? 0,
    phaseTotal: (phase) => phases.get(phase) ?? 0,
    groupTotal: (group) => groups.get(group) ?? 0,
    total: trials.length,
    max: Math.max(0, ...cells.values()),
  }
}
