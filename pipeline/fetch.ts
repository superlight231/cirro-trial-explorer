import { mkdir, writeFile } from 'node:fs/promises'
import type { RawStudy } from './normalize.ts'
import type { RawSnapshot } from './snapshot.ts'
import { SOURCE, sourceRequestUrl } from './source.ts'

const RAW_DIR = new URL('../data/raw/', import.meta.url)
const MAX_ATTEMPTS = 4
const TIMEOUT_MS = 20_000

/** One page of the API's study search results. */
interface StudiesPage {
  studies: RawStudy[]
  nextPageToken?: string
  totalCount?: number
}

/**
 * Fetches one API page, retrying rate limits, server errors and network failures with backoff.
 * @param url - Page URL
 * @returns The parsed page
 */
async function fetchPage(url: URL): Promise<StudiesPage> {
  for (let attempt = 1; ; attempt++) {
    let retryAfterMs = 1000 * 2 ** (attempt - 1)
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
      if (response.ok) return (await response.json()) as StudiesPage
      if (response.status !== 429 && response.status < 500) {
        throw new Error(`ClinicalTrials.gov returned ${response.status} for ${url}`, { cause: 'fatal' })
      }
      const retryAfter = Number(response.headers.get('retry-after'))
      if (retryAfter > 0) retryAfterMs = retryAfter * 1000
      if (attempt === MAX_ATTEMPTS) throw new Error(`ClinicalTrials.gov returned ${response.status} after ${attempt} attempts`)
    } catch (error) {
      if ((error as Error).cause === 'fatal' || attempt === MAX_ATTEMPTS) throw error
    }
    console.warn(`Attempt ${attempt} failed; retrying in ${retryAfterMs} ms`)
    await new Promise((resolve) => setTimeout(resolve, retryAfterMs))
  }
}

/**
 * Downloads the configured studies and stores them unchanged under `data/raw/`.
 */
async function main() {
  const fetchedAt = new Date().toISOString()
  const studies: RawStudy[] = []
  let totalCount: number | null = null
  let pageToken: string | undefined

  do {
    const page = await fetchPage(sourceRequestUrl(pageToken))
    studies.push(...page.studies)
    totalCount ??= page.totalCount ?? null
    pageToken = page.nextPageToken
  } while (pageToken)

  const raw: RawSnapshot = { fetchedAt, request: sourceRequestUrl().toString(), totalCount, studies }
  await mkdir(RAW_DIR, { recursive: true })
  const file = new URL(`ctgov-${SOURCE.condition}-${fetchedAt.slice(0, 10)}.json`, RAW_DIR)
  await writeFile(file, `${JSON.stringify(raw, null, 2)}\n`)
  console.log(`Saved ${studies.length} of ${totalCount ?? '?'} matching studies to ${file.pathname}`)
}

await main()
