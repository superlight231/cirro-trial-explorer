import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import App from './App.tsx'
import { SCHEMA_VERSION } from './data/types.ts'
import { fixtureTrials, makeSnapshot, makeTrial, vocabulary } from './test/fixtures.ts'

/**
 * Serves the fixture snapshot from a stubbed `fetch`.
 * @param override - Returns a response for URLs that should behave differently
 * @returns The fetch mock
 */
function stubFetch(override?: (url: string) => Response | undefined) {
  const { manifest, trialsFile } = makeSnapshot()
  const fetchMock = vi.fn(async (url: string) => {
    const custom = override?.(url)
    if (custom) return custom
    if (url.endsWith('manifest.json')) return Response.json(manifest)
    if (url.endsWith('trials.json')) return Response.json(trialsFile)
    if (url.endsWith('vocabulary.json')) return Response.json(vocabulary)
    const record = fixtureTrials.find((t) => url.endsWith(`${manifest.files.records}${t.id}.json`))
    if (record) return Response.json(record)
    return new Response('Not found', { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

/**
 * Renders the app at a hash URL.
 * @param hash - Starting hash
 */
function renderAt(hash = '#/') {
  window.history.replaceState(null, '', `/${hash}`)
  render(<App />)
}

describe('App', () => {
  it('counts open trials without a phase under the same rows as the chart', async () => {
    const trials = [
      ...fixtureTrials,
      makeTrial({ id: 'NCT00000005', status: 'RECRUITING', phase: 'NA' }),
      makeTrial({ id: 'NCT00000006', status: 'RECRUITING', phase: 'OBSERVATIONAL', studyType: 'OBSERVATIONAL' }),
      makeTrial({ id: 'NCT00000007', status: 'RECRUITING', phase: 'OBSERVATIONAL', studyType: 'OBSERVATIONAL' }),
    ]
    const { manifest, trialsFile } = makeSnapshot(trials)
    stubFetch((url) => {
      if (url.endsWith('manifest.json')) return Response.json(manifest)
      if (url.endsWith('trials.json')) return Response.json(trialsFile)
    })
    renderAt('#/')

    await screen.findByRole('button', { name: '2 trials: Observational (no phase), Open to enrollment' })
    expect(screen.getByRole('button', { name: '1 trial: No phase (not applicable), Open to enrollment' })).toBeInTheDocument()
    expect(screen.getByText(/by stage:/)).toHaveTextContent(
      'Open to enrollment by stage: 1 early (up to Phase 1/2), 1 Phase 2, 0 late (Phase 2/3 or later), 1 with no phase and 2 observational.',
    )
  })

  it('filters the list from a chart count and clears it on a second click', async () => {
    stubFetch()
    renderAt()
    const user = userEvent.setup()
    const openTotal = await screen.findByRole('button', { name: '2 trials: Open to enrollment, any phase' })
    expect(screen.getByText(/by stage:/)).toHaveTextContent(
      'Open to enrollment by stage: 1 early (up to Phase 1/2), 1 Phase 2, 0 late (Phase 2/3 or later).',
    )

    await user.click(openTotal)
    expect(window.location.hash).toBe('#/?status=OPEN')
    expect(openTotal).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('status')).toHaveTextContent('2 of 4 trials match')
    expect(within(screen.getByRole('list', { name: '' })).getAllByRole('heading', { level: 3 })).toHaveLength(2)
    await user.click(screen.getByRole('button', { name: 'Go to the 2 selected trials' }))
    expect(screen.getByRole('heading', { level: 2, name: 'Trials' })).toHaveFocus()

    await user.click(openTotal)
    expect(screen.queryByRole('button', { name: /^Go to the/ })).not.toBeInTheDocument()
    expect(window.location.hash).toBe('#/')
    expect(screen.getByRole('status')).toHaveTextContent('4 of 4 trials match')
  })

  it('offers no jump to the list when the chart selection matches nothing', async () => {
    stubFetch()
    renderAt('#/?status=OPEN&q=nomatch')
    await screen.findByRole('heading', { level: 1, name: 'Glioblastoma clinical trials' })
    expect(screen.getByRole('status')).toHaveTextContent('0 of 4 trials match')
    expect(screen.queryByRole('button', { name: /^Go to the/ })).not.toBeInTheDocument()
  })

  it('lets Back undo a chart selection but not each typed search letter', async () => {
    stubFetch()
    renderAt()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: '2 trials: Open to enrollment, any phase' }))
    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'vac')
    expect(window.location.hash).toBe('#/?q=vac&status=OPEN')

    window.history.back()
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('4 of 4 trials match'))
    expect(window.location.hash).toBe('#/')
  })

  it('moves focus to the results when a chip or "Clear all filters" removes itself', async () => {
    stubFetch()
    renderAt('#/?status=OPEN&q=vaccine')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Status: Open to enrollment/ }))
    expect(screen.getByRole('heading', { level: 2, name: 'Trials' })).toHaveFocus()

    await user.click(screen.getByRole('button', { name: 'Clear all filters' }))
    expect(window.location.hash).toBe('#/')
    expect(screen.getByRole('heading', { level: 2, name: 'Trials' })).toHaveFocus()
  })

  it('says how many open trials have an unconfirmed status and links to them', async () => {
    const trials = fixtureTrials.map((t) => (t.id === 'NCT00000001' ? { ...t, notes: ['STATUS_NOT_VERIFIED' as const] } : t))
    const { trialsFile } = makeSnapshot(trials)
    stubFetch((url) => (url.endsWith('trials.json') ? Response.json(trialsFile) : undefined))
    renderAt()
    await userEvent.setup().click(await screen.findByRole('link', { name: '1 not confirmed in the past year' }))
    expect(window.location.hash).toBe('#/?status=OPEN&caveat=STATUS_NOT_VERIFIED')
    expect(await screen.findByRole('status')).toHaveTextContent('1 of 4 trials match')
    expect(screen.getByRole('heading', { level: 2, name: 'Trials' })).toHaveFocus()
    expect(screen.getByRole('link', { name: 'Glioblastoma Trial Explorer' })).toHaveAttribute('href', '#/')
  })

  it('says how many not-yet-recruiting trials are past their planned dates and links to them', async () => {
    const trials = fixtureTrials.map((t) =>
      t.id === 'NCT00000002' ? { ...t, status: 'NOT_YET_RECRUITING', notes: ['OVERDUE_ESTIMATE' as const] } : t,
    )
    const { trialsFile } = makeSnapshot(trials)
    stubFetch((url) => (url.endsWith('trials.json') ? Response.json(trialsFile) : undefined))
    renderAt()
    await userEvent.setup().click(await screen.findByRole('link', { name: '1 of the 1 “Not yet recruiting” trials' }))
    expect(window.location.hash).toBe('#/?status=UPCOMING&caveat=OVERDUE_ESTIMATE')
    expect(await screen.findByRole('status')).toHaveTextContent('1 of 4 trials match')
    expect(screen.queryByRole('link', { name: /“Not yet recruiting” trials$/ })).not.toBeInTheDocument()
  })

  it('hides the unconfirmed-status link while another caveat filter would make its count disagree', async () => {
    const trials = fixtureTrials.map((t) =>
      t.id === 'NCT00000001' ? { ...t, notes: ['STATUS_NOT_VERIFIED' as const, 'OVERDUE_ESTIMATE' as const] } : t,
    )
    const { trialsFile } = makeSnapshot(trials)
    stubFetch((url) => (url.endsWith('trials.json') ? Response.json(trialsFile) : undefined))
    renderAt('#/?caveat=OVERDUE_ESTIMATE')
    await screen.findByRole('heading', { level: 1, name: 'Glioblastoma clinical trials' })
    expect(screen.getByRole('status')).toHaveTextContent('1 of 4 trials match')
    expect(screen.queryByRole('link', { name: /not confirmed in the past year/ })).not.toBeInTheDocument()
  })

  it('shows long lists in pages and keeps a returning reader’s trial in view', async () => {
    const trials = Array.from({ length: 60 }, (_, i) =>
      makeTrial({ id: `NCT1${String(i).padStart(7, '0')}`, title: `Study ${i + 1}` }),
    )
    const { manifest, trialsFile } = makeSnapshot(trials)
    stubFetch((url) => {
      if (url.endsWith('manifest.json')) return Response.json(manifest)
      if (url.endsWith('trials.json')) return Response.json(trialsFile)
      const record = trials.find((t) => url.endsWith(`${t.id}.json`))
      if (record) return Response.json(record)
    })
    renderAt()
    const user = userEvent.setup()
    const list = (await screen.findByRole('link', { name: 'Study 1' })).closest('ol')!
    expect(within(list).getAllByRole('listitem')).toHaveLength(50)

    await user.click(screen.getByRole('button', { name: 'Show 10 more' }))
    expect(within(list).getAllByRole('listitem')).toHaveLength(60)
    expect(screen.getByRole('link', { name: 'Study 51' })).toHaveFocus()
    expect(screen.queryByRole('button', { name: /^Show \d+ more$/ })).not.toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: 'Study 55' }))
    await user.click(await screen.findByRole('link', { name: /back to/i }))
    expect(await screen.findByRole('link', { name: 'Study 55' })).toHaveFocus()
  })

  it('renders Markdown lists in eligibility criteria as lists', async () => {
    const record = makeTrial({
      ...fixtureTrials[1],
      eligibility: { ...fixtureTrials[1].eligibility, criteria: 'Inclusion Criteria:\n\n* Age 18 or older\n* Newly diagnosed' },
    })
    stubFetch((url) => (url.endsWith('records/NCT00000002.json') ? Response.json(record) : undefined))
    renderAt('#/trials/NCT00000002')
    await userEvent.setup().click(await screen.findByText('Show full criteria'))
    const item = screen.getByText('Age 18 or older')
    expect(item.tagName).toBe('LI')
    expect(item.textContent).not.toContain('*')
  })

  it('shows an error with a working retry when the data fails to load', async () => {
    let failures = 1
    const fetchMock = stubFetch((url) =>
      url.endsWith('manifest.json') && failures-- > 0 ? new Response('', { status: 500 }) : undefined,
    )
    renderAt()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("Couldn't load the data (error 500). Try again in a minute.")

    await userEvent.setup().click(within(alert).getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Glioblastoma clinical trials' })).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/manifest\.json$/), expect.objectContaining({ cache: 'no-cache' }))
  })

  it('explains a network failure in plain words', async () => {
    stubFetch((url) => {
      if (url.endsWith('manifest.json')) throw new TypeError('Failed to fetch')
    })
    renderAt()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("Couldn't reach the server.")
    expect(alert).not.toHaveTextContent('Failed to fetch')
  })

  it.each([
    ['a different snapshot', { snapshotId: 'older' }],
    ['a different schema version', { schemaVersion: SCHEMA_VERSION + 1 }],
    ['a different trial count', { trials: [] }],
  ])('refuses a trials file from %s', async (_, change) => {
    const { trialsFile } = makeSnapshot()
    stubFetch((url) => (url.endsWith('trials.json') ? Response.json({ ...trialsFile, ...change }) : undefined))
    renderAt()
    expect(await screen.findByRole('alert')).toHaveTextContent('out of sync')
  })

  it('asks for a reload when the manifest uses an unknown schema version', async () => {
    const { manifest } = makeSnapshot()
    stubFetch((url) => (url.endsWith('manifest.json') ? Response.json({ ...manifest, schemaVersion: SCHEMA_VERSION + 1 }) : undefined))
    renderAt()
    expect(await screen.findByRole('alert')).toHaveTextContent('Reload the page')
  })

  it('moves focus to the trial heading and back to the same link on return', async () => {
    stubFetch()
    renderAt()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('link', { name: 'Radiation dose study' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Radiation dose study' })).toHaveFocus()

    await user.click(screen.getByRole('link', { name: /back to/i }))
    expect(await screen.findByRole('link', { name: 'Radiation dose study' })).toHaveFocus()
  })

  it('labels estimated and actual dates', async () => {
    stubFetch()
    renderAt()
    const card = (await screen.findByRole('link', { name: 'Vaccine study' })).closest('li')!
    expect(card).toHaveTextContent('Jan 15, 2020 – Jun 2027 (est.)')
    expect(card).toHaveTextContent('NCT00000001 · Updated Jan 10, 2024')

    await userEvent.setup().click(within(card).getByRole('link', { name: 'Vaccine study' }))
    await screen.findByRole('heading', { level: 2, name: 'Timeline' })
    const [start, primary] = document.querySelectorAll('.timeline-list li')
    expect(start).toHaveTextContent(/^Start.*Jan 15, 2020\s*Actual$/)
    expect(primary).toHaveTextContent(/^Primary completion.*Jun 2027\s*Estimated$/)
  })

  it('marks an estimated date that has already passed', async () => {
    const vaccine = fixtureTrials[0]
    const record = { ...vaccine, dates: { ...vaccine.dates, completion: { date: '2026-10', estimated: true } } }
    stubFetch((url) => (url.endsWith(`${vaccine.id}.json`) ? Response.json(record) : undefined))
    renderAt(`#/trials/${vaccine.id}`)
    await screen.findByText('Estimated, now past')
    const [, primary, completion] = document.querySelectorAll('.timeline-list li')
    expect(primary).toHaveTextContent(/Jun 2027\s*Estimated$/)
    expect(completion).toHaveTextContent(/^Study completion.*Oct 2026\s*Estimated, now past$/)
  })

  it('keeps the search in the address', async () => {
    stubFetch()
    renderAt()
    const user = userEvent.setup()
    await user.type(await screen.findByRole('searchbox', { name: 'Search' }), 'vaccine')
    expect(window.location.hash).toBe('#/?q=vaccine')
    expect(screen.getByRole('status')).toHaveTextContent('1 of 4 trials match')
    expect(screen.getByText('Trials in the chart').nextElementSibling).toHaveTextContent('1')
  })

  it('shows a trial with its caveats and explains terms on request', async () => {
    stubFetch()
    renderAt('#/trials/NCT00000004')
    const user = userEvent.setup()
    expect(await screen.findByRole('heading', { level: 1, name: 'Imaging cohort' })).toBeInTheDocument()
    expect(screen.getByRole('complementary', { name: 'Read this record with care' })).toHaveTextContent('Enrollment not reported.')

    const termButton = await screen.findByRole('button', { name: 'What does “Enrollment” mean?' })
    const definition = vocabulary.terms.find((t) => t.key === 'enrollment')!.description
    expect(screen.queryByText(definition)).not.toBeVisible()
    await user.click(termButton)
    expect(screen.getByText(definition)).toBeVisible()
    expect(termButton).toHaveAttribute('aria-expanded', 'true')
    await user.keyboard('{Escape}')
    expect(screen.queryByText(definition)).not.toBeVisible()
    expect(termButton).toHaveAttribute('aria-expanded', 'false')
  })

  it('shows the trial header while its record fails to load, with a working retry', async () => {
    let failures = 1
    stubFetch((url) => (url.endsWith('records/NCT00000003.json') && failures-- > 0 ? new Response('', { status: 503 }) : undefined))
    renderAt('#/trials/NCT00000003')
    expect(await screen.findByRole('heading', { level: 1, name: 'Drug combination study' })).toBeInTheDocument()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("Couldn't load this trial's details (error 503).")
    expect(alert).not.toHaveTextContent('snapshots/')

    await userEvent.setup().click(within(alert).getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Reason given: Slow accrual')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('asks for a reload when a newer snapshot has replaced the one the page loaded', async () => {
    const { manifest } = makeSnapshot()
    let manifestRequests = 0
    stubFetch((url) => {
      if (url.endsWith('manifest.json') && manifestRequests++ > 0) return Response.json({ ...manifest, snapshotId: 'newer' })
      if (url.includes('/records/')) return new Response('', { status: 404 })
    })
    renderAt('#/trials/NCT00000003')
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Reload the page to see the latest version.')
    expect(within(alert).getByRole('button', { name: 'Reload page' })).toBeInTheDocument()
    expect(within(alert).queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
  })

  it('clamps a long summary until the reader expands it', async () => {
    const long = makeTrial({ ...fixtureTrials[1], summary: 'Long summary. '.repeat(60) })
    stubFetch((url) => (url.endsWith('records/NCT00000002.json') ? Response.json(long) : undefined))
    renderAt('#/trials/NCT00000002')
    const toggle = await screen.findByRole('button', { name: 'Show full summary' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await userEvent.setup().click(toggle)
    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute('aria-expanded', 'true')
  })

  it('explains when a trial is not in the snapshot', async () => {
    stubFetch()
    renderAt('#/trials/NCT99999999')
    expect(await screen.findByRole('heading', { level: 1, name: 'Trial not found' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /^look it up on ClinicalTrials\.gov\s*\(external site\)$/ })).toHaveAttribute(
      'href',
      'https://clinicaltrials.gov/study/NCT99999999',
    )
  })

  it('limits the glossary to values that appear in the collection', async () => {
    stubFetch()
    renderAt('#/about')
    const types = (await screen.findByRole('heading', { level: 2, name: 'Study types' })).closest('section')!
    expect(within(types).getByText('Interventional')).toBeInTheDocument()
    expect(within(types).queryByText('Expanded access')).not.toBeInTheDocument()
    expect(screen.queryByText(/Available/)).not.toBeInTheDocument()
  })

  it('shows a not-found page for unknown addresses', async () => {
    stubFetch()
    renderAt('#/nope')
    expect(await screen.findByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument()
    expect(document.title).toBe('Page not found | Glioblastoma Trial Explorer')
  })

  it('offers a way out of an empty result', async () => {
    stubFetch()
    renderAt('#/?q=nothing-matches-this')
    const user = userEvent.setup()
    const empty = (await screen.findByRole('heading', { level: 3, name: 'No trials match these filters' })).parentElement!

    await user.click(within(empty).getByRole('button', { name: 'Clear all filters' }))
    expect(window.location.hash).toBe('#/')
    expect(screen.getByRole('status')).toHaveTextContent('4 of 4 trials match')
  })
})
