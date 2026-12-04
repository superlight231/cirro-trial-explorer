import { useVocabulary } from '../data/vocabulary.ts'
import type { TrialListItem } from '../data/types.ts'

/**
 * Shows a trial's status, colored by its status group.
 * @param props - The registry status key
 * @returns Status badge
 */
function StatusBadge({ status }: { status: string }) {
  const lookup = useVocabulary()
  const entry = lookup.status(status)
  return <span className={`badge badge-${entry.group.toLowerCase()}`}>{entry.label}</span>
}

/**
 * Shows status, phase and study type badges for a trial.
 * @param props - The trial
 * @returns Badge row
 */
export function TrialBadges({ trial }: { trial: TrialListItem }) {
  const lookup = useVocabulary()
  return (
    <p className="badges">
      <StatusBadge status={trial.status} />
      <span className="pill">{lookup.phase(trial.phase).label}</span>
      <span className="pill">{lookup.studyType(trial.studyType).label}</span>
    </p>
  )
}
