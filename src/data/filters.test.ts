import { describe, expect, it } from 'vitest'
import { fixtureTrials, makeTrial, vocabulary } from '../test/fixtures.ts'
import { countMatrix, filterTrials, matchesQuery, parseFilters, serializeFilters, sortTrials } from './filters.ts'
import { createLookup } from './vocabulary.ts'

const lookup = createLookup(vocabulary)

describe('URL filters', () => {
  it('round-trips through the query string and drops defaults', () => {
    const filters = parseFilters(new URLSearchParams('q=vaccine&phase=PHASE1&status=OPEN&caveat=ENROLLMENT_MISSING&sort=start'))
    expect(filters).toEqual({ q: 'vaccine', phase: 'PHASE1', group: 'OPEN', type: null, note: 'ENROLLMENT_MISSING', sort: 'start' })
    expect(serializeFilters(filters)).toBe('q=vaccine&phase=PHASE1&status=OPEN&caveat=ENROLLMENT_MISSING&sort=start')
    expect(serializeFilters(parseFilters(new URLSearchParams()))).toBe('')
  })

  it('falls back to recently updated for an unknown sort and leaves the default out of the URL', () => {
    const filters = parseFilters(new URLSearchParams('sort=bogus'))
    expect(filters.sort).toBe('updated')
    expect(serializeFilters(filters)).toBe('')
  })
})

describe('matchesQuery', () => {
  it('requires every word, across titles, interventions and sponsor', () => {
    const trial = makeTrial({ id: 'NCT00000009', title: 'Vaccine study', sponsor: { name: 'Duke University', class: 'OTHER' } })
    expect(matchesQuery(trial, 'vaccine duke')).toBe(true)
    expect(matchesQuery(trial, 'TEMOZOLOMIDE')).toBe(true)
    expect(matchesQuery(trial, 'vaccine stanford')).toBe(false)
  })

  it('finds a trial by the country of its sites', () => {
    const trial = makeTrial({ id: 'NCT00000009', locations: { siteCount: 2, countries: ['Canada', 'France'] } })
    expect(matchesQuery(trial, 'canada')).toBe(true)
    expect(matchesQuery(trial, 'germany')).toBe(false)
  })
})

describe('filterTrials and countMatrix', () => {
  it('gives every chart cell the same count the list shows when that cell is selected', () => {
    const { base } = filterTrials(fixtureTrials, parseFilters(new URLSearchParams()), lookup)
    const matrix = countMatrix(base, lookup)
    for (const phase of vocabulary.phases) {
      for (const group of vocabulary.statusGroups) {
        const filters = { ...parseFilters(new URLSearchParams()), phase: phase.key, group: group.key }
        expect(filterTrials(fixtureTrials, filters, lookup).visible).toHaveLength(matrix.cell(phase.key, group.key))
      }
    }
    expect(matrix.total).toBe(fixtureTrials.length)
  })

  it('counts the chart before the chart selection but after search', () => {
    const filters = parseFilters(new URLSearchParams('q=study&status=OPEN'))
    const { base, visible } = filterTrials(fixtureTrials, filters, lookup)
    expect(base.map((t) => t.id)).toEqual(['NCT00000001', 'NCT00000002', 'NCT00000003'])
    expect(visible.map((t) => t.id)).toEqual(['NCT00000001', 'NCT00000002'])
    expect(countMatrix(base, lookup).groupTotal('OPEN')).toBe(2)
  })

  it('filters by data caveat', () => {
    const { visible } = filterTrials(fixtureTrials, parseFilters(new URLSearchParams('caveat=ENROLLMENT_MISSING')), lookup)
    expect(visible.map((t) => t.id)).toEqual(['NCT00000004'])
  })
})

describe('sortTrials', () => {
  it('puts records missing the sort value last', () => {
    expect(sortTrials(fixtureTrials, 'enrollment').at(-1)?.id).toBe('NCT00000004')
  })

  it('keeps registry order for ties', () => {
    expect(sortTrials(fixtureTrials, 'updated').map((t) => t.id)).toEqual(fixtureTrials.map((t) => t.id))
  })
})
