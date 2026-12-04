import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import vocabulary from '../data/vocabulary.json' with { type: 'json' }
import { countMatrix, filterTrials, parseFilters } from '../src/data/filters.ts'
import type { Vocabulary } from '../src/data/types.ts'
import { createLookup } from '../src/data/vocabulary.ts'
import { buildFromDisk, publishedFiles } from './build.ts'
import type { RawStudy } from './normalize.ts'
import { buildSnapshot } from './snapshot.ts'
import { sourceRequestUrl } from './source.ts'
import { validateVocabulary } from './validate.ts'

const vocab = vocabulary as Vocabulary

/**
 * Builds a minimal valid raw study.
 * @param id - NCT number
 * @returns Raw study
 */
function study(id: string): RawStudy {
  return {
    protocolSection: {
      identificationModule: { nctId: id, briefTitle: `Study ${id}` },
      statusModule: { overallStatus: 'COMPLETED' },
      designModule: { studyType: 'OBSERVATIONAL', enrollmentInfo: { count: 10 } },
    },
  }
}

/**
 * Wraps studies in a raw download.
 * @param studies - Raw studies
 * @returns Raw snapshot
 */
function raw(studies: RawStudy[]) {
  return { fetchedAt: '2026-11-26T12:00:00.000Z', request: sourceRequestUrl().toString(), totalCount: studies.length, studies }
}

describe('buildSnapshot', () => {
  it('gives identical output for identical input', () => {
    const studies = [study('NCT00000001'), study('NCT00000002')]
    expect(buildSnapshot(raw(studies), vocab)).toEqual(buildSnapshot(raw(studies), vocab))
    expect(buildSnapshot(raw(studies), vocab).manifest.snapshotId).toMatch(/^2026-11-26-[0-9a-f]{8}$/)
  })

  it('changes the snapshot ID when the data changes', () => {
    const a = buildSnapshot(raw([study('NCT00000001')]), vocab)
    const b = buildSnapshot(raw([study('NCT00000002')]), vocab)
    expect(a.manifest.snapshotId).not.toBe(b.manifest.snapshotId)
  })

  it('refuses duplicate records', () => {
    expect(() => buildSnapshot(raw([study('NCT00000001'), study('NCT00000001')]), vocab)).toThrow(/duplicate/)
  })

  it('refuses a download that is missing some of the registry matches', () => {
    const partial = { ...raw([study('NCT00000001'), study('NCT00000002')]), totalCount: 3 }
    expect(() => buildSnapshot(partial, vocab)).toThrow(/2 of 3 matching studies/)
  })

  it('refuses a download made with a different query', () => {
    const old = { ...raw([study('NCT00000001')]), request: 'https://clinicaltrials.gov/api/v2/studies?query.cond=glioblastoma' }
    expect(() => buildSnapshot(old, vocab)).toThrow(/different query/)
  })

  it('leaves the trial-page fields out of the list and keeps them in each record', () => {
    const built = buildSnapshot(raw([study('NCT00000001')]), vocab)
    expect(built.trialsFile.trials[0]).not.toHaveProperty('eligibility')
    expect(built.records[0]).toHaveProperty('eligibility')
    expect([...publishedFiles(built).keys()]).toContain(`${built.manifest.files.records}NCT00000001.json`)
  })

  it('refuses to publish when too many records are rejected', () => {
    const studies = [...Array.from({ length: 9 }, (_, i) => study(`NCT0000000${i}`)), study('bad-id')]
    expect(() => buildSnapshot(raw(studies), vocab)).toThrow(/1 of 10 records rejected/)
  })

  it('refuses a vocabulary that is missing a required key', () => {
    const broken = { ...vocab, dataNotes: vocab.dataNotes.slice(1) }
    expect(validateVocabulary(broken)).toEqual(['vocabulary.dataNotes is missing ENROLLMENT_MISSING'])
    expect(() => buildSnapshot(raw([study('NCT00000001')]), broken)).toThrow(/Invalid vocabulary/)
  })
})

describe('published data', () => {
  it('matches a fresh build of the newest raw download', async () => {
    const { built } = await buildFromDisk()
    for (const [path, contents] of publishedFiles(built)) {
      expect(await readFile(new URL(`../public/data/${path}`, import.meta.url), 'utf8'), path).toBe(contents)
    }
  })

  it('puts every trial in exactly one chart cell, matching the list for that cell', async () => {
    const { built } = await buildFromDisk()
    const { trials } = built.trialsFile
    const lookup = createLookup(built.vocabulary)
    const matrix = countMatrix(trials, lookup)
    let counted = 0
    for (const phase of built.vocabulary.phases) {
      for (const group of built.vocabulary.statusGroups) {
        const filters = { ...parseFilters(new URLSearchParams()), phase: phase.key, group: group.key }
        const cell = matrix.cell(phase.key, group.key)
        expect(filterTrials(trials, filters, lookup).visible, `${phase.key} × ${group.key}`).toHaveLength(cell)
        counted += cell
      }
    }
    expect(counted).toBe(built.manifest.trialCount)
  })
})
