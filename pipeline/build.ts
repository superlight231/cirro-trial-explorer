import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import type { Vocabulary } from '../src/data/types.ts'
import { buildSnapshot } from './snapshot.ts'
import type { BuiltSnapshot, RawSnapshot } from './snapshot.ts'

const RAW_DIR = new URL('../data/raw/', import.meta.url)
const VOCABULARY_FILE = new URL('../data/vocabulary.json', import.meta.url)
const PUBLISH_DIR = new URL('../public/data/', import.meta.url)
const SNAPSHOTS_DIR = new URL('snapshots/', PUBLISH_DIR)

/**
 * Loads the newest raw download (file names sort by date) and builds a snapshot from it.
 * @returns The built snapshot and the raw file it came from
 */
export async function buildFromDisk(): Promise<{ built: BuiltSnapshot; rawFile: string }> {
  const rawFile = (await readdir(RAW_DIR)).filter((f) => f.endsWith('.json')).sort().at(-1)
  if (!rawFile) throw new Error('No raw snapshot in data/raw; run `npm run data:fetch` first')
  const raw = JSON.parse(await readFile(new URL(rawFile, RAW_DIR), 'utf8')) as RawSnapshot
  const vocabulary = JSON.parse(await readFile(VOCABULARY_FILE, 'utf8')) as Vocabulary
  return { built: buildSnapshot(raw, vocabulary), rawFile }
}

/**
 * Serializes each published file. Snapshot files are minified for transfer; the manifest stays readable.
 * @param built - Built snapshot
 * @returns File contents keyed by path relative to `public/data/`
 */
export function publishedFiles(built: BuiltSnapshot): Map<string, string> {
  const { files } = built.manifest
  return new Map([
    [files.trials, JSON.stringify(built.trialsFile)],
    [files.vocabulary, JSON.stringify(built.vocabulary)],
    ...built.records.map((trial): [string, string] => [`${files.records}${trial.id}.json`, JSON.stringify(trial)]),
    ['manifest.json', `${JSON.stringify(built.manifest, null, 2)}\n`],
  ])
}

/**
 * Lists published files whose contents differ from a fresh build, plus leftover snapshot folders.
 * @param files - Expected file contents
 * @param snapshotId - The only snapshot folder that should exist
 * @returns Paths that are missing, stale or left over
 */
async function staleFiles(files: Map<string, string>, snapshotId: string): Promise<string[]> {
  const stale: string[] = []
  for (const [path, contents] of files) {
    const current = await readFile(new URL(path, PUBLISH_DIR), 'utf8').catch(() => null)
    if (current !== contents) stale.push(path)
  }
  for (const dir of await readdir(SNAPSHOTS_DIR).catch(() => [])) {
    if (dir !== snapshotId) stale.push(`snapshots/${dir}`)
  }
  return stale
}

/**
 * Writes the snapshot folder first and the manifest last, so a reader never sees a manifest
 * pointing at files that don't exist yet. Older snapshot folders are then removed.
 * @param built - Built snapshot
 * @param files - Serialized files
 */
async function publish(built: BuiltSnapshot, files: Map<string, string>) {
  await mkdir(new URL(built.manifest.files.records, PUBLISH_DIR), { recursive: true })
  for (const [path, contents] of files) {
    if (path !== 'manifest.json') await writeFile(new URL(path, PUBLISH_DIR), contents)
  }
  const manifestTmp = new URL('manifest.json.tmp', PUBLISH_DIR)
  await writeFile(manifestTmp, files.get('manifest.json')!)
  await rename(manifestTmp, new URL('manifest.json', PUBLISH_DIR))
  for (const dir of await readdir(SNAPSHOTS_DIR)) {
    if (dir !== built.manifest.snapshotId) await rm(new URL(`${dir}/`, SNAPSHOTS_DIR), { recursive: true })
  }
}

/**
 * Builds the published data, or with `--check` only verifies the committed copy is current.
 */
async function main() {
  const { built, rawFile } = await buildFromDisk()
  const files = publishedFiles(built)
  const { trialCount, snapshotId } = built.manifest

  if (process.argv.includes('--check')) {
    const stale = await staleFiles(files, snapshotId)
    if (stale.length) {
      console.error(`Published data is out of date (${stale.join(', ')}). Run \`npm run data:build\`.`)
      process.exitCode = 1
    } else {
      console.log(`Published data matches ${rawFile} (snapshot ${snapshotId}).`)
    }
    return
  }

  await publish(built, files)
  const noted = built.trialsFile.trials.filter((t) => t.notes.length > 0).length
  console.log(`Published snapshot ${snapshotId} from ${rawFile}: ${trialCount} trials, ${noted} with data notes.`)
  for (const r of built.rejected) console.warn(`Rejected ${r.id ?? '(no id)'}: ${r.reason}`)
}

if (fileURLToPath(import.meta.url) === process.argv[1]) await main()
