import type { CSSProperties, FocusEvent } from 'react'
import type { Matrix } from '../data/filters.ts'
import type { PhaseEntry, StatusGroupEntry } from '../data/types.ts'
import { Term } from './Term.tsx'

/** Props for {@link PhaseStatusMatrix}. */
interface PhaseStatusMatrixProps {
  matrix: Matrix
  phases: PhaseEntry[]
  groups: StatusGroupEntry[]
  selectedPhase: string | null
  selectedGroup: string | null
  onSelect: (phase: string | null, group: string | null) => void
}

/**
 * Scrolls the focused cell out from under the pinned first and last columns, which browsers ignore when scrolling to focus.
 * @param event - Focus event from inside the scroll box
 */
function keepClearOfPinned(event: FocusEvent<HTMLDivElement>) {
  const box = event.currentTarget
  const cell = (event.target as HTMLElement).closest('td, th')
  const row = cell?.parentElement
  if (!cell || !row || getComputedStyle(cell).position === 'sticky') return
  const edge = (el: Element | null, side: 'left' | 'right') =>
    el && getComputedStyle(el).position === 'sticky' ? el.getBoundingClientRect()[side] : null
  const left = edge(row.firstElementChild, 'right') ?? box.getBoundingClientRect().left
  const right = edge(row.lastElementChild, 'left') ?? box.getBoundingClientRect().right
  const rect = (event.target as HTMLElement).getBoundingClientRect()
  if (rect.left < left) box.scrollLeft -= left - rect.left
  else if (rect.right > right) box.scrollLeft += Math.min(rect.right - right, rect.left - left)
}

/**
 * Table of trial counts by phase (rows) and status group (columns), shaded by count.
 * Every count is a button that filters the list to the trials it counts.
 * @param props - Counts, axes, current selection and selection handler
 * @returns The chart
 */
export function PhaseStatusMatrix({ matrix, phases, groups, selectedPhase, selectedGroup, onSelect }: PhaseStatusMatrixProps) {
  const maxPhaseTotal = Math.max(1, ...phases.map((p) => matrix.phaseTotal(p.key)))
  const maxGroupTotal = Math.max(1, ...groups.map((g) => matrix.groupTotal(g.key)))

  /**
   * Renders one count as a filter button, or a plain zero.
   * @param count - Trials counted
   * @param phase - Phase it filters to, or null for any status's total
   * @param group - Status group it filters to, or null for any phase's total
   * @param label - Accessible description of what is counted
   * @param shaded - Whether to shade by count (body cells only)
   * @param bar - For totals, a bar sized to this share of the largest total, across or upwards
   * @returns Cell contents
   */
  const countButton = (
    count: number,
    phase: string | null,
    group: string | null,
    label: string,
    shaded = false,
    bar?: { share: number; axis: 'x' | 'y' },
  ) => {
    const pressed = selectedPhase === phase && selectedGroup === group
    if (count === 0 && !pressed) return <span className="count count-zero">0</span>
    const style = shaded && matrix.max > 0 ? ({ '--t': count / matrix.max } as CSSProperties) : undefined
    const barStyle = bar ? ({ '--bar': bar.share } as CSSProperties) : undefined
    const barClass = bar ? ` count-bar-${bar.axis}` : ''
    return (
      <button
        type="button"
        className={`count${shaded ? ' count-shaded' : ''}${barClass}`}
        style={style ?? barStyle}
        aria-pressed={pressed}
        aria-label={`${count} ${count === 1 ? 'trial' : 'trials'}: ${label}`}
        onClick={() => (pressed ? onSelect(null, null) : onSelect(phase, group))}
      >
        {count}
      </button>
    )
  }

  return (
    <div className="table-scroll" role="region" aria-labelledby="matrix-title" tabIndex={0} onFocus={keepClearOfPinned}>
      <table className="matrix">
        <caption className="visually-hidden">Trials by phase and status. Select a count to list those trials.</caption>
        <thead>
          <tr>
            <th scope="col" className="matrix-corner">
              Phase <span aria-hidden="true">╲</span> Status
            </th>
            {groups.map((group) => (
              <th key={group.key} scope="col">
                <Term label={group.label} definition={group.description}>
                  {group.short}
                </Term>
              </th>
            ))}
            <th scope="col">Total</th>
          </tr>
        </thead>
        <tbody>
          {phases.map((phase) => (
            <tr key={phase.key}>
              <th scope="row">
                <Term label={phase.label} definition={phase.description}>
                  {phase.short}
                </Term>
              </th>
              {groups.map((group) => (
                <td key={group.key}>
                  {countButton(matrix.cell(phase.key, group.key), phase.key, group.key, `${phase.label}, ${group.label}`, true)}
                </td>
              ))}
              <td className="matrix-total">
                {countButton(matrix.phaseTotal(phase.key), phase.key, null, `${phase.label}, any status`, false, {
                  share: matrix.phaseTotal(phase.key) / maxPhaseTotal,
                  axis: 'x',
                })}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">Total</th>
            {groups.map((group) => (
              <td key={group.key} className="matrix-total">
                {countButton(matrix.groupTotal(group.key), null, group.key, `${group.label}, any phase`, false, {
                  share: matrix.groupTotal(group.key) / maxGroupTotal,
                  axis: 'y',
                })}
              </td>
            ))}
            <td className="matrix-total">
              <span className="count">{matrix.total}</span>
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}
