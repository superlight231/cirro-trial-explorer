import { useEffect, useMemo, useRef, useState } from 'react'
import { AboutPage } from './components/AboutPage.tsx'
import { ExplorePage } from './components/ExplorePage.tsx'
import { EmptyState, ErrorState, LoadingState } from './components/States.tsx'
import { TrialDetail } from './components/TrialDetail.tsx'
import { formatDate } from './data/format.ts'
import { useSnapshot } from './data/snapshot.ts'
import type { Snapshot } from './data/snapshot.ts'
import { createLookup, VocabularyContext } from './data/vocabulary.ts'
import { exploreHref, trialHref, useRoute } from './router.ts'
import type { Route } from './router.ts'

const SITE_NAME = 'Glioblastoma Trial Explorer'

/**
 * Picks the browser tab title for a route.
 * @param route - Current route
 * @param snapshot - Loaded snapshot, if any
 * @returns Document title
 */
function pageTitle(route: Route, snapshot: Snapshot | null): string {
  if (route.page === 'about') return `About the data | ${SITE_NAME}`
  if (route.page === 'missing') return `Page not found | ${SITE_NAME}`
  if (route.page === 'trial') {
    const trial = snapshot?.trialsFile.trials.find((t) => t.id === route.id)
    return `${trial ? trial.title : route.id} | ${SITE_NAME}`
  }
  return SITE_NAME
}

/**
 * Root component: loads the snapshot, routes between pages and manages focus on navigation.
 * @returns The app
 */
export default function App() {
  const { state, retry } = useSnapshot()
  const route = useRoute()
  const snapshot = state.status === 'ready' ? state.data : null
  const lookup = useMemo(() => (snapshot ? createLookup(snapshot.vocabulary) : null), [snapshot])
  const previousRoute = useRef<Route | null>(null)
  const main = useRef<HTMLElement>(null)

  // Remember the last explore URL so "Back" and "Explore" links keep the reader's filters.
  const [exploreHash, setExploreHash] = useState('#/')
  const currentExploreHash = route.page === 'explore' ? exploreHref(route.params.toString()) : null
  if (currentExploreHash && currentExploreHash !== exploreHash) setExploreHash(currentExploreHash)

  useEffect(() => {
    document.title = pageTitle(route, snapshot)
  }, [route, snapshot])

  // Move focus to the new page's heading so keyboard and screen reader users land on the new content.
  // Returning from a trial focuses that trial's link instead, keeping their place in the list.
  useEffect(() => {
    const previous = previousRoute.current
    previousRoute.current = route
    if (!previous || (previous.page === 'explore' && route.page === 'explore')) return
    if (route.page === 'explore' && previous.page === 'trial') {
      const link = document.querySelector<HTMLAnchorElement>(`a[href="${trialHref(previous.id)}"]`)
      if (link) {
        link.focus()
        return
      }
    }
    window.scrollTo(0, 0)
    main.current?.querySelector<HTMLElement>('h1')?.focus()
  }, [route])

  let content
  if (state.status === 'loading') content = <LoadingState />
  else if (state.status === 'error') content = <ErrorState message={state.message} reload={state.reload} onRetry={retry} />
  else if (route.page === 'explore') {
    const { trials, source } = state.data.trialsFile
    content = <ExplorePage trials={trials} scope={source.query} params={route.params} />
  } else if (route.page === 'trial') {
    content = (
      <TrialDetail
        id={route.id}
        trial={state.data.trialsFile.trials.find((t) => t.id === route.id)}
        manifest={state.data.manifest}
        backHref={exploreHash}
      />
    )
  } else if (route.page === 'about') content = <AboutPage trialsFile={state.data.trialsFile} />
  else {
    content = (
      <div className="panel">
        <h1 tabIndex={-1}>Page not found</h1>
        <EmptyState title="There's nothing at this address">
          <p>
            <a href="#/">Go to the trial overview</a>
          </p>
        </EmptyState>
      </div>
    )
  }

  return (
    <>
      <a
        className="skip-link"
        href="#/"
        onClick={(event) => {
          event.preventDefault()
          main.current?.focus()
        }}
      >
        Skip to content
      </a>
      <header className="site-header">
        <div className="container header-inner">
          <a className="brand" href="#/">
            <span className="brand-mark" aria-hidden="true" />
            {SITE_NAME}
          </a>
          <nav aria-label="Main">
            <a href={exploreHash} aria-current={route.page === 'explore' ? 'page' : undefined}>
              Explore
            </a>
            <a href="#/about" aria-current={route.page === 'about' ? 'page' : undefined}>
              About the data
            </a>
          </nav>
          {snapshot && (
            <p className="data-stamp">
              Data as of <time dateTime={snapshot.manifest.dataAsOf}>{formatDate(snapshot.manifest.dataAsOf)}</time> from
              ClinicalTrials.gov
            </p>
          )}
        </div>
      </header>
      <main id="main" ref={main} tabIndex={-1} className="container">
        {lookup ? <VocabularyContext.Provider value={lookup}>{content}</VocabularyContext.Provider> : content}
      </main>
      <footer className="site-footer container">
        <p>
          Built from public ClinicalTrials.gov records for demonstration. Not medical advice: talk to a doctor before
          joining a trial. MIT licensed.
        </p>
      </footer>
    </>
  )
}
