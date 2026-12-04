import { formatDate, isBefore, toTime } from '../data/format.ts'
import type { Trial, TrialDate } from '../data/types.ts'
import { useVocabulary } from '../data/vocabulary.ts'
import { Term } from './Term.tsx'

/** Props for {@link Timeline}. */
interface TimelineProps {
  dates: Trial['dates']
  dataAsOf: string
}

/**
 * Plots start and completion dates against the snapshot date. Solid line is the past,
 * dashed is still planned; hollow markers are estimates. The list below carries the same facts as text.
 * @param props - Trial dates and the snapshot date
 * @returns The timeline
 */
export function Timeline({ dates, dataAsOf }: TimelineProps) {
  const lookup = useVocabulary()
  const milestones = [
    { key: 'start', label: 'Start', date: dates.start, definition: '' },
    {
      key: 'primary',
      label: 'Primary completion',
      date: dates.primaryCompletion,
      definition: lookup.term('primaryCompletion').description,
    },
    { key: 'completion', label: 'Study completion', date: dates.completion, definition: lookup.term('completion').description },
  ].filter((m): m is typeof m & { date: TrialDate } => m.date !== null)

  if (milestones.length === 0) return <p className="muted">No start or completion dates are reported.</p>

  const now = toTime(dataAsOf)
  const times = milestones.map((m) => toTime(m.date.date))
  const min = Math.min(...times, now)
  const max = Math.max(...times, now)
  const position = (time: number) => (max === min ? 50 : ((time - min) / (max - min)) * 100)
  const first = Math.min(...times)
  const last = Math.max(...times)
  const pastEnd = Math.min(Math.max(now, first), last)

  return (
    <div className="timeline">
      <div className="timeline-track" aria-hidden="true">
        <span className="timeline-line" style={{ left: `${position(first)}%`, width: `${position(pastEnd) - position(first)}%` }} />
        <span
          className="timeline-line timeline-line-planned"
          style={{ left: `${position(pastEnd)}%`, width: `${position(last) - position(pastEnd)}%` }}
        />
        {milestones.map((m) => (
          <span
            key={m.key}
            className={`timeline-marker${m.date.estimated ? ' is-estimated' : ''}`}
            style={{ left: `${position(toTime(m.date.date))}%` }}
          />
        ))}
        <span
          className={`timeline-now${position(now) > 80 ? ' at-end' : position(now) < 20 ? ' at-start' : ''}`}
          style={{ left: `${position(now)}%` }}
        >
          <span>Data as of {formatDate(dataAsOf)}</span>
        </span>
      </div>
      <ol className="timeline-list">
        {milestones.map((m) => (
          <li key={m.key}>
            <span className={`timeline-marker legend${m.date.estimated ? ' is-estimated' : ''}`} aria-hidden="true" />
            <span className="timeline-label">
              <Term label={m.label} definition={m.definition} />
            </span>
            <span>{formatDate(m.date.date)}</span>
            <span className={`tag${m.date.estimated ? ' tag-estimated' : ''}`}>
              {!m.date.estimated ? 'Actual' : isBefore(m.date.date, dataAsOf) ? 'Estimated, now past' : 'Estimated'}
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}
