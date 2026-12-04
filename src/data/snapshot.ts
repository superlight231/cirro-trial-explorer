import { useCallback, useEffect, useState } from 'react'
import { SCHEMA_VERSION } from './types.ts'
import type { Manifest, Trial, TrialsFile, Vocabulary } from './types.ts'

const DATA_URL = `${import.meta.env.BASE_URL}data/`

/** Everything the app needs from one published snapshot. */
export interface Snapshot {
  manifest: Manifest
  trialsFile: TrialsFile
  vocabulary: Vocabulary
}

/** Loading progress of a data file. `reload` means retrying can't help; only a page reload can. */
export type LoadState<T> =
  | { status: 'loading' }
  | { status: 'error'; message: string; reload: boolean }
  | { status: 'ready'; data: T }

/** A failure caused by data published after the page loaded. */
class StaleDataError extends Error {}

/**
 * Fetches and parses one JSON file.
 * @param url - File URL
 * @param init - Fetch options
 * @param what - What the file holds, for error messages (e.g. "this trial's details")
 * @returns Parsed JSON
 */
async function getJson<T>(url: string, init: RequestInit, what = 'the data'): Promise<T> {
  const response = await fetch(url, init).catch((error: Error) => {
    if (error.name === 'AbortError') throw error
    throw new Error("Couldn't reach the server. Check your connection and try again.")
  })
  if (!response.ok) {
    const advice = response.status >= 500 ? ' Try again in a minute.' : ''
    throw new Error(`Couldn't load ${what} (error ${response.status}).${advice}`)
  }
  try {
    return (await response.json()) as T
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error
    throw new Error(`The file holding ${what} is damaged. Try again in a minute.`)
  }
}

/**
 * Loads the manifest, then the snapshot files it points to. The manifest is always revalidated;
 * snapshot files never change once published, so the browser cache may keep them.
 * @param baseUrl - Folder holding `manifest.json`
 * @param signal - Aborts the requests
 * @returns The snapshot
 * @throws When a file is missing, or the files don't belong to the same snapshot
 */
export async function loadSnapshot(baseUrl: string, signal?: AbortSignal): Promise<Snapshot> {
  const manifest = await getJson<Manifest>(`${baseUrl}manifest.json`, { cache: 'no-cache', signal })
  if (manifest.schemaVersion !== SCHEMA_VERSION) {
    throw new StaleDataError('The data format has changed since this page loaded. Reload the page to update it.')
  }
  const [trialsFile, vocabulary] = await Promise.all([
    getJson<TrialsFile>(`${baseUrl}${manifest.files.trials}`, { signal }, 'the trial list'),
    getJson<Vocabulary>(`${baseUrl}${manifest.files.vocabulary}`, { signal }, 'the glossary'),
  ])
  if (
    trialsFile.schemaVersion !== SCHEMA_VERSION ||
    trialsFile.snapshotId !== manifest.snapshotId ||
    !Array.isArray(trialsFile.trials) ||
    trialsFile.trials.length !== manifest.trialCount
  ) {
    throw new Error('The data files are out of sync. Try again in a minute.')
  }
  return { manifest, trialsFile, vocabulary }
}

/**
 * Loads one trial's full record from the snapshot the manifest points to. When that fails, checks
 * whether a newer snapshot has replaced it, since old snapshots are eventually deleted.
 * @param baseUrl - Folder holding `manifest.json`
 * @param manifest - Manifest of the loaded snapshot
 * @param id - NCT number
 * @param signal - Aborts the request
 * @returns The full trial
 * @throws When the file is missing or holds a different trial
 */
export async function loadTrialRecord(baseUrl: string, manifest: Manifest, id: string, signal?: AbortSignal): Promise<Trial> {
  let trial: Trial
  try {
    trial = await getJson<Trial>(`${baseUrl}${manifest.files.records}${id}.json`, { signal }, "this trial's details")
  } catch (error) {
    if (signal?.aborted) throw error
    const latest = await getJson<Manifest>(`${baseUrl}manifest.json`, { cache: 'no-cache', signal }).catch(() => null)
    if (latest && latest.snapshotId !== manifest.snapshotId) {
      throw new StaleDataError('The data has been updated since this page loaded. Reload the page to see the latest version.')
    }
    throw error
  }
  if (trial.id !== id) throw new StaleDataError('The data files are out of sync. Reload the page.')
  return trial
}

/**
 * Runs a loader and exposes a retry for failures.
 * @param load - Fetches the data; memoize it so it only changes when the data to load does
 * @returns Current state and a retry function
 */
function useLoad<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [state, setState] = useState<LoadState<T>>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal).then(
      (data) => setState({ status: 'ready', data }),
      (error: Error) => {
        if (!controller.signal.aborted) {
          setState({ status: 'error', message: error.message, reload: error instanceof StaleDataError })
        }
      },
    )
    return () => controller.abort()
  }, [load, attempt])

  const retry = () => {
    setState({ status: 'loading' })
    setAttempt((n) => n + 1)
  }
  return { state, retry }
}

/**
 * Loads the published snapshot once and exposes a retry for failures.
 * @param baseUrl - Folder holding `manifest.json`
 * @returns Current state and a retry function
 */
export function useSnapshot(baseUrl = DATA_URL) {
  return useLoad(useCallback((signal: AbortSignal) => loadSnapshot(baseUrl, signal), [baseUrl]))
}

/**
 * Loads one trial's full record. Give the calling component `key={id}`, so opening another trial
 * starts from the loading state instead of showing the previous record.
 * @param manifest - Manifest of the loaded snapshot
 * @param id - NCT number
 * @param baseUrl - Folder holding `manifest.json`
 * @returns Current state and a retry function
 */
export function useTrialRecord(manifest: Manifest, id: string, baseUrl = DATA_URL) {
  return useLoad(useCallback((signal: AbortSignal) => loadTrialRecord(baseUrl, manifest, id, signal), [baseUrl, manifest, id]))
}
