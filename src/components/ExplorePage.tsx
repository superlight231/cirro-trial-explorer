import { Fragment, useMemo } from 'react'
import { countMatrix, filterTrials, parseFilters, serializeFilters, sortTrials } from '../data/filters.ts'
import type { Filters } from '../data/filters.ts'
import type { TrialListItem } from '../data/types.ts'
import { useVocabulary } from '../data/vocabulary.ts'
import { exploreHref, pushHash, replaceHash } from '../router.ts'
import { FilterBar } from './FilterBar.tsx'
import { PhaseStatusMatrix } from './PhaseStatusMatrix.tsx'
import { TrialList } from './TrialList.tsx'

/** Phases summarized as early-stage (up to Phase 1/2) and late-stage (Phase 2/3 or later). */
const EARLY_PHASES = ['EARLY_PHASE1', 'PHASE1', 'PHASE1_PHASE2']
const LATE_PHASES = ['PHASE2_PHASE3', 'PHASE3', 'PHASE4']
/** Wording for the chart rows without a phase, which the summary lists separately. */
const OTHER_PHASES: Record<string, string> = {
  NA: 'with no phase',
  OBSERVATIONAL: 'observational',
  NOT_REPORTED: 'with phase not reported',
}

/**
 * Overview chart plus the filterable list it drives.
 * @param props - All trials, which studies they are, and the URL parameters holding the filters
 * @returns The explore page
 */
export function ExplorePage({ trials, scope, params }: { trials: TrialListItem[]; scope: string; params: URLSearchParams }) {
  const lookup = useVocabulary()
  const filters = useMemo(() => parseFilters(params), [params])
  const { base, visible } = useMemo(() => filterTrials(trials, filters, lookup), [trials, filters, lookup])
  const matrix = useMemo(() => countMatrix(base, lookup), [base, lookup])
  const sorted = useMemo(() => sortTrials(visible, filters.sort), [visible, filters.sort])

  // Axes come from the whole snapshot so rows and columns don't jump around while searching.
  const axes = useMemo(() => {
    const all = countMatrix(trials, lookup)
    return {
      phases: lookup.vocabulary.phases.filter((p) => all.phaseTotal(p.key) > 0),
      groups: lookup.vocabulary.statusGroups.filter((g) => all.groupTotal(g.key) > 0),
    }
  }, [trials, lookup])

  const update = (change: Partial<Filters>) => {
    const href = exploreHref(serializeFilters({ ...filters, ...change }))
    if (Object.keys(change).every((key) => key === 'q')) replaceHash(href)
    else pushHash(href)
  }
  // For controls that disappear once used, so keyboard focus doesn't fall back to the page body.
  const focusResults = () => document.getElementById('results-title')?.focus()
  const openCount = matrix.groupTotal('OPEN')
  const openUnverified = base.filter(
    (t) => lookup.status(t.status).group === 'OPEN' && t.notes.includes('STATUS_NOT_VERIFIED'),
  ).length
  const upcomingOverdue = base.filter(
    (t) => lookup.status(t.status).group === 'UPCOMING' && t.notes.includes('OVERDUE_ESTIMATE'),
  ).length
  const openIn = (phases: string[]) => phases.reduce((sum, phase) => sum + matrix.cell(phase, 'OPEN'), 0)
  const openEarly = openIn(EARLY_PHASES)
  const openMid = openIn(['PHASE2'])
  const openLate = openIn(LATE_PHASES)
  const openOther = Object.entries(OTHER_PHASES)
    .map(([phase, wording]) => ({ phase, wording, count: matrix.cell(phase, 'OPEN') }))
    .filter(({ count }) => count > 0)
  const stoppedCount = matrix.groupTotal('STOPPED')
  const share = (n: number) => (base.length ? `${Math.round((n / base.length) * 100)}%` : '–')

  return (
    <>
      <section className="panel overview" aria-labelledby="overview-title">
        <div className="overview-intro">
          <h1 id="overview-title" tabIndex={-1}>
            Glioblastoma clinical trials
          </h1>
          <p className="lede">
            Where is research into this aggressive brain cancer in the development pipeline, and which studies can
            patients join today?
          </p>
          <p className="hint">This collection: {scope}.</p>
        </div>
        <dl className="stats">
          <div>
            <dt>Trials {base.length < trials.length ? 'in the chart' : 'in this collection'}</dt>
            <dd>{base.length}</dd>
          </div>
          <div>
            <dt>{lookup.statusGroup('OPEN').label}</dt>
            <dd>
              {openCount} <span className="stat-share">{share(openCount)}</span>
              {openUnverified > 0 && (!filters.note || filters.note === 'STATUS_NOT_VERIFIED') && (
                <a
                  className="stat-note"
                  href={exploreHref(serializeFilters({ ...filters, phase: null, group: 'OPEN', note: 'STATUS_NOT_VERIFIED' }))}
                  onClick={focusResults}
                >
                  {openUnverified} not confirmed in the past year
                </a>
              )}
            </dd>
          </div>
          <div>
            <dt>{lookup.statusGroup('STOPPED').label}</dt>
            <dd>
              {stoppedCount} <span className="stat-share">{share(stoppedCount)}</span>
            </dd>
          </div>
        </dl>
        {openCount > 0 && (
          <p className="takeaway">
            {lookup.statusGroup('OPEN').label} by stage: <strong>{openEarly}</strong> early (up to Phase 1/2),{' '}
            <strong>{openMid}</strong> Phase 2, <strong>{openLate}</strong> late (Phase 2/3 or later)
            {openOther.map(({ phase, wording, count }, i) => (
              <Fragment key={phase}>
                {i === openOther.length - 1 ? ' and ' : ', '}
                <strong>{count}</strong> {wording}
              </Fragment>
            ))}
            .
          </p>
        )}
        <h2 id="matrix-title" className="matrix-title">
          Trials by phase and status
        </h2>
        <p className="hint">
          Darker cells hold more trials, and bars compare the totals. Select a number to list those trials below; select it again to clear. Use the{' '}
          <span className="hint-q" aria-hidden="true">?</span>
          <span className="visually-hidden">question-mark</span> buttons for plain-language definitions.
        </p>
        <p className="scroll-hint" aria-hidden="true">
          Swipe the table sideways to see every status →
        </p>
        <PhaseStatusMatrix
          matrix={matrix}
          phases={axes.phases}
          groups={axes.groups}
          selectedPhase={filters.phase}
          selectedGroup={filters.group}
          onSelect={(phase, group) => update({ phase, group })}
        />
        {upcomingOverdue > 0 && !filters.note && (
          <p className="hint">
            <a
              href={exploreHref(serializeFilters({ ...filters, phase: null, group: 'UPCOMING', note: 'OVERDUE_ESTIMATE' }))}
              onClick={focusResults}
            >
              {upcomingOverdue} of the {matrix.groupTotal('UPCOMING')} “{lookup.statusGroup('UPCOMING').label}” trials
            </a>{' '}
            have a planned start or completion date that has already passed, so their status may be out of date.
          </p>
        )}
        {(filters.phase || filters.group) && sorted.length > 0 && (
          <p className="matrix-jump">
            <button type="button" className="link-button" onClick={focusResults}>
              Go to the {sorted.length} selected {sorted.length === 1 ? 'trial' : 'trials'}
              <span aria-hidden="true"> ↓</span>
            </button>
          </p>
        )}
      </section>

      <section className="panel" aria-labelledby="results-title">
        <h2 id="results-title" tabIndex={-1}>
          Trials
        </h2>
        <FilterBar trials={trials} visible={sorted} filters={filters} onChange={update} onDismiss={focusResults} />
        <TrialList
          trials={sorted}
          onClear={() => {
            update({ q: '', phase: null, group: null, type: null, note: null })
            focusResults()
          }}
        />
      </section>
    </>
  )
}
