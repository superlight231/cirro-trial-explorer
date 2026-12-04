import type { ReactNode } from 'react'

/**
 * Placeholder shown while data loads.
 * @param props - What is loading
 * @returns Loading message
 */
export function LoadingState({ label = 'Loading trials…' }: { label?: string }) {
  return (
    <div className="state" role="status">
      <span className="spinner" aria-hidden="true" />
      <p>{label}</p>
    </div>
  )
}

/**
 * Explains a failed load and offers a retry, or a page reload when the data changed underneath.
 * The message carries any advice, since only the loader knows what went wrong.
 * @param props - Error message, retry handler, whether only a reload helps, and heading text and level
 * @returns Error message
 */
export function ErrorState({
  message,
  onRetry,
  reload = false,
  title = "We couldn't load the trials",
  level = 1,
}: {
  message: string
  onRetry: () => void
  reload?: boolean
  title?: string
  level?: 1 | 2
}) {
  const Heading = level === 1 ? 'h1' : 'h2'
  return (
    <div className="state state-error" role="alert">
      <Heading>{title}</Heading>
      <p>{message}</p>
      {reload ? (
        <button type="button" className="button" onClick={() => window.location.reload()}>
          Reload page
        </button>
      ) : (
        <button type="button" className="button" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  )
}

/**
 * Message for a page or list with nothing to show.
 * @param props - Heading text and level, explanation and optional action
 * @returns Empty-state message
 */
export function EmptyState({ title, children, level = 2 }: { title: string; children: ReactNode; level?: 2 | 3 }) {
  const Heading = level === 2 ? 'h2' : 'h3'
  return (
    <div className="state">
      <Heading>{title}</Heading>
      {children}
    </div>
  )
}
