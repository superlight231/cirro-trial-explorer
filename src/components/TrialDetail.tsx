import { useState } from 'react'
import type { ReactNode } from 'react'
import { formatAgeRange, formatDate, formatEnrollment, formatSex, humanize } from '../data/format.ts'
import { useTrialRecord } from '../data/snapshot.ts'
import type { Manifest, TrialListItem } from '../data/types.ts'
import { useVocabulary } from '../data/vocabulary.ts'
import { TrialBadges } from './Badges.tsx'
import { RegistryText } from './RegistryText.tsx'
import { EmptyState, ErrorState, LoadingState } from './States.tsx'
import { Term } from './Term.tsx'
import { Timeline } from './Timeline.tsx'

/** Summaries longer than this start clamped (roughly six lines at full width). */
const LONG_SUMMARY_CHARS = 600

/** Props for {@link TrialDetail}. */
interface TrialDetailProps {
  trial: TrialListItem | undefined
  id: string
  manifest: Manifest
  backHref: string
}

/**
 * One row of the key-facts list, with an optional glossary definition for its label.
 * @param props - Label, glossary key and value
 * @returns Fact row
 */
function Fact({ label, term, children }: { label: string; term?: string; children: ReactNode }) {
  const lookup = useVocabulary()
  return (
    <div>
      <dt>{term ? <Term label={label} definition={lookup.term(term).description} /> : label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

/**
 * A summary that starts clamped to a few lines when it is long.
 * @param props - Summary text
 * @returns Summary paragraph, with a toggle when clamped
 */
function Summary({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false)
  const long = text.length > LONG_SUMMARY_CHARS
  return (
    <>
      <RegistryText id="summary-text" text={text} className={long && !expanded ? 'clamped' : undefined} />
      {long && (
        <button type="button" className="link-button" aria-controls="summary-text" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Show less' : 'Show full summary'}
        </button>
      )}
    </>
  )
}

/**
 * The sections built from a trial's full record, which loads separately from the list.
 * @param props - The trial's NCT number and the manifest of the loaded snapshot
 * @returns Detail sections, or a loading or error state
 */
function TrialRecordSections({ id, manifest }: { id: string; manifest: Manifest }) {
  const lookup = useVocabulary()
  const { state, retry } = useTrialRecord(manifest, id)

  if (state.status === 'loading') {
    return (
      <div className="panel">
        <LoadingState label="Loading trial details…" />
      </div>
    )
  }
  if (state.status === 'error') {
    return (
      <div className="panel">
        <ErrorState title="We couldn't load this trial's details" level={2} message={state.message} reload={state.reload} onRetry={retry} />
      </div>
    )
  }

  const trial = state.data
  const status = lookup.status(trial.status)
  const phase = lookup.phase(trial.phase)
  const sponsorClass = trial.sponsor.class ? lookup.sponsorClass(trial.sponsor.class) : null
  const healthy = trial.eligibility.healthyVolunteers

  return (
    <div className="detail-grid">
      <section className="panel" aria-labelledby="summary-title">
        <h2 id="summary-title">Summary</h2>
        {trial.summary ? <Summary text={trial.summary} /> : <p className="muted">The record has no summary.</p>}
        {trial.description && (
          <details>
            <summary>Full description</summary>
            <RegistryText text={trial.description} />
          </details>
        )}
      </section>

      <section className="panel" aria-labelledby="facts-title">
        <h2 id="facts-title">Key facts</h2>
        <dl className="facts">
          <Fact label="Status" term="status">
            {status.label}
            {status.description && <span className="fact-note">{status.description}</span>}
            <span className="fact-note">In the chart under: {lookup.statusGroup(status.group).label}</span>
            {trial.whyStopped && <span className="fact-note">Reason given: {trial.whyStopped}</span>}
          </Fact>
          <Fact label="Phase" term="phase">
            {phase.label}
            {phase.description && <span className="fact-note">{phase.description}</span>}
          </Fact>
          <Fact label="Enrollment" term="enrollment">
            {formatEnrollment(trial.enrollment)}
          </Fact>
          <Fact label="Sponsor" term="sponsor">
            {trial.sponsor.name ?? 'Not reported'}
            {sponsorClass && <span className="fact-note">{sponsorClass.label}</span>}
          </Fact>
          <Fact label="Who can join" term="eligibility">
            {formatAgeRange(trial.eligibility.minAge, trial.eligibility.maxAge)}, {formatSex(trial.eligibility.sex).toLowerCase()}
            <span className="fact-note">
              {healthy === null ? 'Healthy volunteers: not stated' : healthy ? 'Accepts healthy volunteers' : 'No healthy volunteers'}
            </span>
          </Fact>
          <Fact label="Where">
            {trial.locations.siteCount === 0
              ? 'No sites listed'
              : `${trial.locations.siteCount} ${trial.locations.siteCount === 1 ? 'site' : 'sites'}`}
            {trial.locations.countries.length > 0 && <span className="fact-note">{trial.locations.countries.join(', ')}</span>}
          </Fact>
          <Fact label="Results posted" term="hasResults">
            {trial.hasResults ? 'Yes, on ClinicalTrials.gov' : 'No'}
          </Fact>
        </dl>
      </section>

      <section className="panel detail-wide" aria-labelledby="timeline-title">
        <h2 id="timeline-title">Timeline</h2>
        <Timeline dates={trial.dates} dataAsOf={manifest.dataAsOf} />
      </section>

      <section className="panel" aria-labelledby="tests-title">
        <h2 id="tests-title">What the study tests</h2>
        <div className="heading-term">
          <h3>Interventions</h3>
          <Term label="Interventions" definition={lookup.term('intervention').description} buttonOnly />
        </div>
        {trial.interventions.length ? (
          <ul className="plain-list">
            {trial.interventions.map((i, index) => (
              <li key={index}>
                {i.name}
                {i.type && (
                  <>
                    <span className="visually-hidden">, type: </span>
                    <span className="pill pill-small">{humanize(i.type)}</span>
                  </>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">None listed.</p>
        )}
        <div className="heading-term">
          <h3>Primary outcomes</h3>
          <Term label="Primary outcomes" definition={lookup.term('primaryOutcome').description} buttonOnly />
        </div>
        {trial.primaryOutcomes.length ? (
          <ul className="plain-list">
            {trial.primaryOutcomes.map((o, index) => (
              <li key={index}>
                {o.measure}
                {o.timeFrame && <span className="fact-note">Measured: {o.timeFrame}</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">None listed.</p>
        )}
      </section>

      <section className="panel" aria-labelledby="conditions-title">
        <h2 id="conditions-title">Conditions and eligibility</h2>
        <h3 id="conditions-list-title">Conditions</h3>
        <ul className="tag-list" aria-labelledby="conditions-list-title">
          {trial.conditions.map((c) => (
            <li key={c} className="pill">
              {c}
            </li>
          ))}
        </ul>
        {trial.keywords.length > 0 && (
          <>
            <h3 id="keywords-title">Keywords</h3>
            <ul className="tag-list" aria-labelledby="keywords-title">
              {trial.keywords.map((k) => (
                <li key={k} className="pill pill-quiet">
                  {k}
                </li>
              ))}
            </ul>
          </>
        )}
        <h3>Eligibility criteria</h3>
        {trial.eligibility.criteria ? (
          <details>
            <summary>Show full criteria</summary>
            <RegistryText text={trial.eligibility.criteria} />
          </details>
        ) : (
          <p className="muted">Not provided.</p>
        )}
      </section>

      <section className="panel detail-wide" aria-labelledby="record-title">
        <h2 id="record-title">About this record</h2>
        <dl className="facts facts-inline">
          <Fact label="Source">
            <a href={trial.url}>
              {trial.id} on ClinicalTrials.gov<span className="visually-hidden"> (external site)</span>
            </a>
          </Fact>
          <Fact label="First posted">{trial.dates.firstPosted ? formatDate(trial.dates.firstPosted) : 'Not reported'}</Fact>
          <Fact label="Last updated by sponsor">
            {trial.dates.lastUpdated ? formatDate(trial.dates.lastUpdated) : 'Not reported'}
          </Fact>
          <Fact label="Status verified" term="statusVerified">
            {trial.dates.statusVerified ? formatDate(trial.dates.statusVerified) : 'Not reported'}
          </Fact>
          <Fact label="Copied into this explorer">
            {formatDate(manifest.dataAsOf)} <span className="fact-note">Snapshot {manifest.snapshotId}</span>
          </Fact>
        </dl>
      </section>
    </div>
  )
}

/**
 * One trial explained in plain language, with its caveats and source. The header comes from the
 * list so it shows at once; the rest waits for the full record.
 * @param props - The trial (undefined when not in this snapshot), its ID, the manifest and the back link
 * @returns Detail page, or a not-found message
 */
export function TrialDetail({ trial, id, manifest, backHref }: TrialDetailProps) {
  const lookup = useVocabulary()
  const back = (
    <a className="back-link" href={backHref}>
      <span aria-hidden="true">← </span>Back to trials
    </a>
  )

  if (!trial) {
    return (
      <div className="panel">
        {back}
        <h1 tabIndex={-1}>Trial not found</h1>
        <EmptyState title={`${id} isn't in this collection`}>
          <p>
            It may have dropped out of the {manifest.trialCount} trials in the latest snapshot. You can still{' '}
            <a href={`https://clinicaltrials.gov/study/${id}`}>
              look it up on ClinicalTrials.gov<span className="visually-hidden"> (external site)</span>
            </a>
            .
          </p>
        </EmptyState>
      </div>
    )
  }

  return (
    <article className="detail">
      {back}
      <header className="panel detail-header">
        <p className="eyebrow">
          <Term label="NCT number" definition={lookup.term('nctId').description}>
            {trial.id}
          </Term>
          {trial.acronym && <span> · {trial.acronym}</span>}
        </p>
        <h1 tabIndex={-1}>{trial.title}</h1>
        {trial.officialTitle && trial.officialTitle !== trial.title && (
          <p className="official-title">Official title: {trial.officialTitle}</p>
        )}
        <TrialBadges trial={trial} />
      </header>

      {trial.notes.length > 0 && (
        <aside className="panel notice" aria-labelledby="caveats-title">
          <h2 id="caveats-title">Read this record with care</h2>
          <ul>
            {trial.notes.map((note) => (
              <li key={note}>
                <strong>{lookup.dataNote(note).label}.</strong> {lookup.dataNote(note).description}
              </li>
            ))}
          </ul>
        </aside>
      )}

      <TrialRecordSections key={trial.id} id={trial.id} manifest={manifest} />
    </article>
  )
}
