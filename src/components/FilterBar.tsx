import { useMemo } from 'react'
import { SORTS } from '../data/filters.ts'
import type { Filters, SortKey } from '../data/filters.ts'
import type { TrialListItem } from '../data/types.ts'
import { useVocabulary } from '../data/vocabulary.ts'

/** Props for {@link FilterBar}. */
interface FilterBarProps {
  trials: TrialListItem[]
  visible: TrialListItem[]
  filters: Filters
  onChange: (change: Partial<Filters>) => void
  /** Called after a chip or "Clear all filters" removes itself, to move focus somewhere stable. */
  onDismiss: () => void
}

/**
 * Search, filter and sort controls, the chart selection as removable chips, and a live result count.
 * @param props - All trials, the trials shown, current filters, change handler and focus handler
 * @returns The filter bar
 */
export function FilterBar({ trials, visible, filters, onChange, onDismiss }: FilterBarProps) {
  const lookup = useVocabulary()
  const { studyTypes, notes } = useMemo(() => {
    const presentTypes = new Set(trials.map((t) => t.studyType))
    const presentNotes = new Set(trials.flatMap((t) => t.notes))
    return {
      studyTypes: lookup.vocabulary.studyTypes.filter((t) => presentTypes.has(t.key)),
      notes: lookup.vocabulary.dataNotes.filter((n) => presentNotes.has(n.key as TrialListItem['notes'][number])),
    }
  }, [trials, lookup])

  const hasFilters = Boolean(filters.q.trim() || filters.phase || filters.group || filters.type || filters.note)
  const chartSelection: { label: string; clear: Partial<Filters> }[] = []
  if (filters.phase) chartSelection.push({ label: `Phase: ${lookup.phase(filters.phase).label}`, clear: { phase: null } })
  if (filters.group) {
    chartSelection.push({ label: `Status: ${lookup.statusGroup(filters.group).label}`, clear: { group: null } })
  }

  return (
    <div className="filter-bar">
      <form className="filters" role="search" onSubmit={(event) => event.preventDefault()}>
        <div className="field field-search">
          <label htmlFor="filter-q">Search</label>
          <input
            id="filter-q"
            type="search"
            value={filters.q}
            placeholder="Drug, sponsor, country, NCT number…"
            onChange={(event) => onChange({ q: event.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor="filter-type">Study type</label>
          <select id="filter-type" value={filters.type ?? ''} onChange={(event) => onChange({ type: event.target.value || null })}>
            <option value="">All types</option>
            {studyTypes.map((type) => (
              <option key={type.key} value={type.key}>
                {type.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="filter-note">Data caveat</label>
          <select id="filter-note" value={filters.note ?? ''} onChange={(event) => onChange({ note: event.target.value || null })}>
            <option value="">Any</option>
            {notes.map((note) => (
              <option key={note.key} value={note.key}>
                {note.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="filter-sort">Sort by</label>
          <select id="filter-sort" value={filters.sort} onChange={(event) => onChange({ sort: event.target.value as SortKey })}>
            {Object.entries(SORTS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </form>

      <div className="result-summary">
        <p role="status" aria-live="polite">
          <strong>{visible.length}</strong> of {trials.length} trials match
        </p>
        {chartSelection.length > 0 && (
          <ul className="chips" aria-label="Chart selection">
            {chartSelection.map((chip) => (
              <li key={chip.label}>
                <button
                  type="button"
                  className="chip"
                  onClick={() => {
                    onChange(chip.clear)
                    onDismiss()
                  }}
                >
                  {chip.label}
                  <span aria-hidden="true"> ×</span>
                  <span className="visually-hidden"> (remove)</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {hasFilters && (
          <button
            type="button"
            className="link-button"
            onClick={() => {
              onChange({ q: '', phase: null, group: null, type: null, note: null })
              onDismiss()
            }}
          >
            Clear all filters
          </button>
        )}
      </div>
    </div>
  )
}
