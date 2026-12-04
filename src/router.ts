import { useMemo, useSyncExternalStore } from 'react'

/** The page a hash URL points to. */
export type Route =
  | { page: 'explore'; params: URLSearchParams }
  | { page: 'trial'; id: string }
  | { page: 'about' }
  | { page: 'missing' }

/**
 * Parses a hash such as `#/?phase=PHASE2` or `#/trials/NCT01234567`.
 * Hash URLs keep the site fully static: any host can serve it without rewrite rules.
 * @param hash - `location.hash`
 * @returns The route
 */
export function parseHash(hash: string): Route {
  const [path, query = ''] = hash.replace(/^#/, '').split('?')
  if (path === '' || path === '/') return { page: 'explore', params: new URLSearchParams(query) }
  if (path === '/about') return { page: 'about' }
  const trial = /^\/trials\/(NCT\d{8})$/.exec(path)
  return trial ? { page: 'trial', id: trial[1] } : { page: 'missing' }
}

/**
 * Builds the hash for the explore page with the given query string.
 * @param query - Serialized filters
 * @returns Hash URL
 */
export function exploreHref(query = ''): string {
  return query ? `#/?${query}` : '#/'
}

/**
 * Builds the hash for one trial.
 * @param id - NCT number
 * @returns Hash URL
 */
export function trialHref(id: string): string {
  return `#/trials/${id}`
}

/**
 * Replaces the current URL without adding a history entry, so typing a search doesn't flood Back.
 * @param hash - New hash URL
 */
export function replaceHash(hash: string) {
  history.replaceState(history.state, '', hash)
  window.dispatchEvent(new HashChangeEvent('hashchange'))
}

/**
 * Moves to a new URL with a history entry, so Back undoes the change.
 * @param hash - New hash URL
 */
export function pushHash(hash: string) {
  window.location.hash = hash
}

/**
 * Subscribes to hash changes.
 * @param onChange - Called on every change
 * @returns Unsubscribe function
 */
function subscribe(onChange: () => void) {
  window.addEventListener('hashchange', onChange)
  return () => window.removeEventListener('hashchange', onChange)
}

/**
 * Returns the route for the current URL and re-renders when it changes.
 * @returns Current route
 */
export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash)
  return useMemo(() => parseHash(hash), [hash])
}
