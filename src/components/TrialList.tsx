import { useEffect, useRef, useState } from 'react'
import { formatDate, formatEnrollment } from '../data/format.ts'
import type { TrialListItem } from '../data/types.ts'
import { useVocabulary } from '../data/vocabulary.ts'
import { trialHref } from '../router.ts'
import { TrialBadges } from './Badges.tsx'
import { EmptyState } from './States.tsx'

/** Countries shown on a card before the rest are summarized as "+N more". */
const MAX_COUNTRIES = 3

/** Cards shown at first, and added by each "Show more". */
const PAGE_SIZE = 50

/** The trial whose page was opened last, so returning to the list can still show its card. */
let lastOpenedId: string | null = null

/** Props for {@link TrialList}. */
interface TrialListProps {
  trials: TrialListItem[]
  onClear: () => void
}

/**
 * Describes a trial's span from start to primary completion.
 * @param trial - Trial
 * @returns e.g. "Jan 2020 – Mar 2024 (est.)"
 */
function dateRange(trial: TrialListItem): string {
  const part = (d: TrialListItem['dates']['start']) => (d ? `${formatDate(d.date)}${d.estimated ? ' (est.)' : ''}` : 'not reported')
  return `${part(trial.dates.start)} – ${part(trial.dates.primaryCompletion)}`
}

/**
 * Lists a trial's site countries, shortened when there are many.
 * @param trial - Trial
 * @returns e.g. "France, Germany, Italy +4 more"
 */
function countries(trial: TrialListItem): string {
  const all = trial.locations.countries
  if (all.length === 0) return 'No sites listed'
  const shown = all.slice(0, MAX_COUNTRIES).join(', ')
  return all.length > MAX_COUNTRIES ? `${shown} +${all.length - MAX_COUNTRIES} more` : shown
}

/**
 * The filtered trials as cards, or an empty state with a way out.
 * @param props - Trials to show and a clear-filters handler
 * @returns The list
 */
export function TrialList({ trials, onClear }: TrialListProps) {
  const lookup = useVocabulary()
  const [shown, setShown] = useState(() => {
    const index = trials.findIndex((t) => t.id === lastOpenedId)
    return Math.max(PAGE_SIZE, Math.ceil((index + 1) / PAGE_SIZE) * PAGE_SIZE)
  })
  const [shownFor, setShownFor] = useState(trials)
  if (shownFor !== trials) {
    setShownFor(trials)
    setShown(PAGE_SIZE)
  }
  const list = useRef<HTMLOListElement>(null)
  const focusIndex = useRef<number | null>(null)
  useEffect(() => {
    if (focusIndex.current === null) return
    list.current?.querySelectorAll<HTMLAnchorElement>('.card-title a')[focusIndex.current]?.focus()
    focusIndex.current = null
  }, [shown])

  if (trials.length === 0) {
    return (
      <EmptyState title="No trials match these filters" level={3}>
        <p>Try a broader search, or clear the filters to see all trials.</p>
        <button type="button" className="button" onClick={onClear}>
          Clear all filters
        </button>
      </EmptyState>
    )
  }

  const remaining = trials.length - shown
  return (
    <>
      <ol className="trial-list" ref={list}>
        {trials.slice(0, shown).map((trial) => (
          <li key={trial.id} className="card">
            <h3 className="card-title">
              <a
                href={trialHref(trial.id)}
                onClick={() => {
                  lastOpenedId = trial.id
                }}
              >
                {trial.title}
              </a>
            </h3>
            <TrialBadges trial={trial} />
            <dl className="card-facts">
              <div>
                <dt>Enrollment</dt>
                <dd>{formatEnrollment(trial.enrollment)}</dd>
              </div>
              <div>
                <dt>Start – primary completion</dt>
                <dd>{dateRange(trial)}</dd>
              </div>
              <div>
                <dt>Sponsor</dt>
                <dd>{trial.sponsor.name ?? 'Not reported'}</dd>
              </div>
              <div>
                <dt>Where</dt>
                <dd>{countries(trial)}</dd>
              </div>
            </dl>
            {trial.notes.length > 0 && (
              <p className="card-notes">
                <span className="caveat-icon" aria-hidden="true">!</span>
                <span>
                  <span className="visually-hidden">Data caveats: </span>
                  {trial.notes.map((note) => lookup.dataNote(note).label).join(' · ')}
                </span>
              </p>
            )}
            <p className="card-id">
              {trial.id}
              {trial.dates.lastUpdated && ` · Updated ${formatDate(trial.dates.lastUpdated)}`}
            </p>
          </li>
        ))}
      </ol>
      {remaining > 0 && (
        <p className="list-more">
          <button
            type="button"
            className="button"
            onClick={() => {
              focusIndex.current = shown
              setShown(shown + PAGE_SIZE)
            }}
          >
            Show {Math.min(remaining, PAGE_SIZE)} more
          </button>
          <span className="muted">
            {shown} of {trials.length} shown
          </span>
        </p>
      )}
    </>
  )
}
