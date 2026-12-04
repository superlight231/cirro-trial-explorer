import { describe, expect, it } from 'vitest'
import vocabulary from '../data/vocabulary.json' with { type: 'json' }
import type { Vocabulary } from '../src/data/types.ts'
import { cleanText, normalizeStudy, toPhase, toTrialDate } from './normalize.ts'
import type { RawStudy } from './normalize.ts'

const context = { vocabulary: vocabulary as Vocabulary, dataAsOf: '2026-11-26' }

/**
 * Builds a complete, valid raw study with optional overrides per module.
 * @param overrides - Modules to replace
 * @returns Raw study
 */
function rawStudy(overrides: NonNullable<RawStudy['protocolSection']> = {}): RawStudy {
  return {
    hasResults: false,
    protocolSection: {
      identificationModule: { nctId: 'NCT01234567', briefTitle: 'A study' },
      statusModule: {
        overallStatus: 'RECRUITING',
        statusVerifiedDate: '2026-10',
        startDateStruct: { date: '2025-01-15', type: 'ACTUAL' },
        primaryCompletionDateStruct: { date: '2028-06', type: 'ESTIMATED' },
      },
      descriptionModule: { briefSummary: 'Summary.' },
      designModule: { studyType: 'INTERVENTIONAL', phases: ['PHASE2'], enrollmentInfo: { count: 40, type: 'ESTIMATED' } },
      contactsLocationsModule: { locations: [{ country: 'France' }, { country: 'Belgium' }, { country: 'France' }] },
      ...overrides,
    },
  }
}

/**
 * Normalizes a raw study and fails the test if it was rejected.
 * @param raw - Raw study
 * @returns The normalized trial
 */
function trialFrom(raw: RawStudy) {
  const result = normalizeStudy(raw, context)
  if (!result.ok) throw new Error(result.reason)
  return result.trial
}

describe('cleanText', () => {
  it('removes registry Markdown escapes and extra blank lines', () => {
    expect(cleanText('Age \\>= 18 \\[177Lu\\] \\& more  \n\n\n\nNext')).toBe('Age >= 18 [177Lu] & more\n\nNext')
  })

  it('decodes HTML entities, including double-encoded ones', () => {
    expect(cleanText('Age &lt; 40, =&lt;21, &amp;amp;lt; 40, &#34;quoted&#34; &unknown;')).toBe(
      'Age < 40, =<21, < 40, "quoted" &unknown;',
    )
  })

  it('unwraps bold text but keeps footnote asterisks', () => {
    expect(cleanText('\\*\\*Brief Summary\\*\\*\nSubject is pregnant.\\*\\*')).toBe('Brief Summary\nSubject is pregnant.**')
  })

  it('returns null for empty or whitespace-only text', () => {
    expect(cleanText(undefined)).toBeNull()
    expect(cleanText('  \n ')).toBeNull()
  })
})

describe('toTrialDate', () => {
  it('keeps month precision and the estimated flag', () => {
    expect(toTrialDate({ date: '2031-10', type: 'ESTIMATED' })).toEqual({ date: '2031-10', estimated: true })
    expect(toTrialDate({ date: '2025-05-19' })).toEqual({ date: '2025-05-19', estimated: false })
  })

  it('rejects malformed dates', () => {
    expect(toTrialDate({ date: 'May 2025' })).toBeNull()
  })
})

describe('toPhase', () => {
  const phases = new Set(vocabulary.phases.map((p) => p.key))

  it('joins combined phases into one key', () => {
    expect(toPhase(['PHASE1', 'PHASE2'], 'INTERVENTIONAL', phases)).toEqual({ phase: 'PHASE1_PHASE2', unrecognized: false })
  })

  it('treats a missing phase as not applicable only for non-interventional studies', () => {
    expect(toPhase(undefined, 'OBSERVATIONAL', phases).phase).toBe('OBSERVATIONAL')
    expect(toPhase(undefined, 'EXPANDED_ACCESS', phases).phase).toBe('NA')
    expect(toPhase([], 'INTERVENTIONAL', phases).phase).toBe('NOT_REPORTED')
    expect(toPhase([], 'NOT_REPORTED', phases).phase).toBe('NOT_REPORTED')
  })

  it('flags combinations the vocabulary does not know', () => {
    expect(toPhase(['PHASE1', 'PHASE3'], 'INTERVENTIONAL', phases)).toEqual({ phase: 'NOT_REPORTED', unrecognized: true })
  })
})

describe('normalizeStudy', () => {
  it('normalizes a complete record without data notes', () => {
    const trial = trialFrom(rawStudy())
    expect(trial).toMatchObject({
      id: 'NCT01234567',
      url: 'https://clinicaltrials.gov/study/NCT01234567',
      phase: 'PHASE2',
      status: 'RECRUITING',
      enrollment: { count: 40, estimated: true },
      locations: { siteCount: 3, countries: ['Belgium', 'France'] },
      notes: [],
    })
  })

  it('lists each intervention once even when several arms repeat it', () => {
    const trial = trialFrom(
      rawStudy({
        armsInterventionsModule: {
          interventions: [
            { type: 'DRUG', name: 'L19TNF' },
            { type: 'DRUG', name: 'Lomustine' },
            { type: 'DRUG', name: 'l19tnf' },
            { type: 'RADIATION', name: 'L19TNF' },
            { type: 'DRUG', name: '  ' },
          ],
        },
      }),
    )
    expect(trial.interventions).toEqual([
      { type: 'DRUG', name: 'L19TNF' },
      { type: 'DRUG', name: 'Lomustine' },
      { type: 'RADIATION', name: 'L19TNF' },
    ])
  })

  it('rejects records without a valid NCT number or title', () => {
    expect(normalizeStudy(rawStudy({ identificationModule: { briefTitle: 'x' } }), context)).toMatchObject({ ok: false })
    expect(normalizeStudy(rawStudy({ identificationModule: { nctId: 'NCT01234567' } }), context)).toMatchObject({
      ok: false,
      reason: 'missing title',
    })
  })

  it('flags missing enrollment, summary, locations and phase', () => {
    const trial = trialFrom(
      rawStudy({
        designModule: { studyType: 'INTERVENTIONAL' },
        descriptionModule: {},
        contactsLocationsModule: {},
      }),
    )
    expect(trial.enrollment.count).toBeNull()
    expect(trial.phase).toBe('NOT_REPORTED')
    expect(trial.notes).toEqual(['ENROLLMENT_MISSING', 'PHASE_NOT_REPORTED', 'SUMMARY_MISSING', 'NO_LOCATIONS'])
  })

  it('maps unrecognized status, study type and sponsor class to not reported and flags them', () => {
    const trial = trialFrom(
      rawStudy({
        statusModule: { overallStatus: 'PAUSED_FOR_REVIEW' },
        designModule: { studyType: 'NEW_TYPE', enrollmentInfo: { count: 1 } },
        sponsorCollaboratorsModule: { leadSponsor: { name: 'Acme', class: 'NEW_CLASS' } },
      }),
    )
    expect(trial.status).toBe('NOT_REPORTED')
    expect(trial.studyType).toBe('NOT_REPORTED')
    expect(trial.sponsor.class).toBeNull()
    expect(trial.notes).toContain('UNRECOGNIZED_VALUE')
  })

  it('flags an unrecognized sponsor class on its own', () => {
    const trial = trialFrom(rawStudy({ sponsorCollaboratorsModule: { leadSponsor: { name: 'Acme', class: 'NEW_CLASS' } } }))
    expect(trial.sponsor.class).toBeNull()
    expect(trial.notes).toContain('UNRECOGNIZED_VALUE')
  })

  it('flags a missing status instead of calling it unknown', () => {
    const trial = trialFrom(rawStudy({ statusModule: {} }))
    expect(trial.status).toBe('NOT_REPORTED')
    expect(trial.notes).toContain('UNRECOGNIZED_VALUE')
  })

  it('flags a missing study type and does not call its missing phase "not applicable"', () => {
    const trial = trialFrom(rawStudy({ designModule: {} }))
    expect(trial.studyType).toBe('NOT_REPORTED')
    expect(trial.phase).toBe('NOT_REPORTED')
    expect(trial.notes).toContain('UNRECOGNIZED_VALUE')
  })

  it('keeps the registry Unknown status as is', () => {
    const trial = trialFrom(rawStudy({ statusModule: { overallStatus: 'UNKNOWN' } }))
    expect(trial.status).toBe('UNKNOWN')
    expect(trial.notes).not.toContain('UNRECOGNIZED_VALUE')
  })

  it('flags a running study whose estimated completion date has passed or whose status is stale', () => {
    const trial = trialFrom(
      rawStudy({
        statusModule: {
          overallStatus: 'ACTIVE_NOT_RECRUITING',
          statusVerifiedDate: '2025-10',
          primaryCompletionDateStruct: { date: '2026-03', type: 'ESTIMATED' },
        },
      }),
    )
    expect(trial.notes).toEqual(['STATUS_NOT_VERIFIED', 'OVERDUE_ESTIMATE'])
  })

  it('treats a status verified within the last 12 months as current', () => {
    const recent = trialFrom(rawStudy({ statusModule: { overallStatus: 'RECRUITING', statusVerifiedDate: '2025-11' } }))
    const stale = trialFrom(rawStudy({ statusModule: { overallStatus: 'RECRUITING', statusVerifiedDate: '2025-10' } }))
    expect(recent.notes).not.toContain('STATUS_NOT_VERIFIED')
    expect(stale.notes).toContain('STATUS_NOT_VERIFIED')
  })

  it('flags a not-yet-recruiting study whose estimated start has passed', () => {
    const trial = trialFrom(
      rawStudy({
        statusModule: {
          overallStatus: 'NOT_YET_RECRUITING',
          statusVerifiedDate: '2026-10',
          startDateStruct: { date: '2026-09', type: 'ESTIMATED' },
        },
      }),
    )
    expect(trial.notes).toEqual(['OVERDUE_ESTIMATE'])
  })

  it('flags a running study whose estimated start or study completion has passed', () => {
    const lateStart = trialFrom(
      rawStudy({
        statusModule: {
          overallStatus: 'RECRUITING',
          statusVerifiedDate: '2026-10',
          startDateStruct: { date: '2026-01', type: 'ESTIMATED' },
          primaryCompletionDateStruct: { date: '2028-06', type: 'ESTIMATED' },
        },
      }),
    )
    const lateCompletion = trialFrom(
      rawStudy({
        statusModule: {
          overallStatus: 'ACTIVE_NOT_RECRUITING',
          statusVerifiedDate: '2026-10',
          primaryCompletionDateStruct: { date: '2025-06', type: 'ACTUAL' },
          completionDateStruct: { date: '2026-09', type: 'ESTIMATED' },
        },
      }),
    )
    expect(lateStart.notes).toEqual(['OVERDUE_ESTIMATE'])
    expect(lateCompletion.notes).toEqual(['OVERDUE_ESTIMATE'])
  })

  it('does not flag finished studies for old verification or past dates', () => {
    const trial = trialFrom(
      rawStudy({
        statusModule: {
          overallStatus: 'COMPLETED',
          statusVerifiedDate: '2019-01',
          primaryCompletionDateStruct: { date: '2018-03', type: 'ESTIMATED' },
        },
      }),
    )
    expect(trial.notes).toEqual([])
  })
})
