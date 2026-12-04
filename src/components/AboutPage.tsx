import { formatDate } from '../data/format.ts'
import type { TrialsFile, VocabEntry } from '../data/types.ts'
import { useVocabulary } from '../data/vocabulary.ts'

/**
 * A titled definition list of vocabulary entries.
 * @param props - Heading, entries and optional extra text per entry
 * @returns Glossary section
 */
function Glossary({ title, entries, extra }: { title: string; entries: VocabEntry[]; extra?: (key: string) => string }) {
  return (
    <section className="panel">
      <h2>{title}</h2>
      <dl className="glossary">
        {entries.map((entry) => (
          <div key={entry.key}>
            <dt>{entry.label}</dt>
            <dd>
              {entry.description}
              {extra && <span className="fact-note">{extra(entry.key)}</span>}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

/**
 * Where the data comes from, how it is processed, and what every term in this collection means.
 * @param props - The loaded trials file
 * @returns About page
 */
export function AboutPage({ trialsFile }: { trialsFile: TrialsFile }) {
  const lookup = useVocabulary()
  const { vocabulary } = lookup
  const { trials } = trialsFile
  const usedStatuses = vocabulary.statuses.filter((s) => trials.some((t) => t.status === s.key))
  const usedGroups = new Set(usedStatuses.map((s) => s.group))
  const used = <T extends VocabEntry>(entries: T[], present: (key: string) => boolean) => entries.filter((e) => present(e.key))
  const statusesIn = (group: string) =>
    `Registry statuses: ${usedStatuses
      .filter((s) => s.group === group)
      .map((s) => s.label)
      .join(', ')}`

  return (
    <div className="about">
      <section className="panel">
        <h1 tabIndex={-1}>About the data</h1>
        <p>
          This explorer shows {trialsFile.trials.length} studies from{' '}
          <a href={trialsFile.source.url}>{trialsFile.source.name}</a>, the U.S. registry of clinical studies, copied on{' '}
          {formatDate(trialsFile.dataAsOf)} (snapshot <code>{trialsFile.snapshotId}</code>). Selection: {trialsFile.source.query}.
          The registry's search also returns related gliomas and multi-cancer studies, matched through glioblastoma or a
          registry synonym such as grade IV astrocytoma.
        </p>
        <p>
          Each record is copied as-is, then cleaned: formatting characters are removed, combined phases such as
          “Phase 1/Phase 2” become one group, the registry's {vocabulary.statuses.filter((s) => s.key !== 'NOT_REPORTED').length} statuses are grouped into{' '}
          {vocabulary.statusGroups.length} plain-language ones, and
          missing or suspicious values are flagged as caveats rather than hidden. The chart and the list are both
          computed from the same snapshot file, so their counts always agree.
        </p>
        <p>
          Registry entries are written by sponsors and may be out of date. Always check the official record, linked
          from every trial page, before making decisions.
        </p>
        <p>The glossary below covers the phases, statuses, study types and caveats that appear in this collection.</p>
      </section>
      <Glossary title="Terms" entries={vocabulary.terms} />
      <Glossary title="Phases" entries={used(vocabulary.phases, (key) => trials.some((t) => t.phase === key))} />
      <Glossary title="Status groups" entries={used(vocabulary.statusGroups, (key) => usedGroups.has(key))} extra={statusesIn} />
      <Glossary title="Study types" entries={used(vocabulary.studyTypes, (key) => trials.some((t) => t.studyType === key))} />
      <Glossary
        title="Data caveats"
        entries={used(vocabulary.dataNotes, (key) => trials.some((t) => (t.notes as string[]).includes(key)))}
      />
    </div>
  )
}
