import { useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'

/** Props for {@link Term}. */
interface TermProps {
  label: string
  definition: string
  children?: ReactNode
  /** Renders only the "?" button, for placing next to a heading that already shows the label. */
  buttonOnly?: boolean
}

/**
 * Shows a word with a "?" button that reveals its plain-language definition.
 * @param props - Term label, its definition, and optional visible text (defaults to the label)
 * @returns The term with its toggle
 */
export function Term({ label, definition, children, buttonOnly = false }: TermProps) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const wrapper = useRef<HTMLSpanElement>(null)
  const popover = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (!open) return
    // Inside a sideways-scrolling area (the chart on phones) the popover can open out of view.
    popover.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    const onPointer = (event: PointerEvent) => {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointer)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointer)
    }
  }, [open])

  if (!definition) return buttonOnly ? null : <>{children ?? label}</>
  return (
    <span className="term" ref={wrapper}>
      {!buttonOnly && (children ?? label)}
      <button
        type="button"
        className="term-button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
      >
        <span aria-hidden="true">?</span>
        <span className="visually-hidden">{`What does “${label}” mean?`}</span>
      </button>
      <span id={id} ref={popover} role="note" className="term-popover" hidden={!open}>
        <strong>{label}:</strong> {definition}
      </span>
    </span>
  )
}
