import type { Trial } from './types.ts'

const dayFormat = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const monthFormat = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const numberFormat = new Intl.NumberFormat('en-US')

/**
 * Turns a coded value such as `DIETARY_SUPPLEMENT` into "Dietary supplement".
 * @param key - Coded value
 * @returns Readable label
 */
export function humanize(key: string): string {
  const text = key.toLowerCase().replace(/_/g, ' ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/**
 * Converts a `YYYY-MM` or `YYYY-MM-DD` date to UTC milliseconds; month-only dates count from the 1st.
 * @param date - Registry date
 * @returns Milliseconds since the epoch
 */
export function toTime(date: string): number {
  return Date.parse(date.length === 7 ? `${date}-01` : date)
}

/**
 * Checks whether a possibly month-only date falls before the snapshot date.
 * @param date - `YYYY-MM` or `YYYY-MM-DD`
 * @param asOf - Snapshot date, `YYYY-MM-DD`
 * @returns True only when the whole period has passed
 */
export function isBefore(date: string, asOf: string): boolean {
  return date.length === 7 ? date < asOf.slice(0, 7) : date < asOf
}

/**
 * Formats a registry date at the precision it was given.
 * @param date - `YYYY-MM` or `YYYY-MM-DD`
 * @returns e.g. "Oct 2031" or "May 19, 2025"
 */
export function formatDate(date: string): string {
  return (date.length === 7 ? monthFormat : dayFormat).format(toTime(date))
}

/**
 * Formats a number with thousands separators.
 * @param value - Number
 * @returns Formatted number
 */
function formatNumber(value: number): string {
  return numberFormat.format(value)
}

/**
 * Describes enrollment, making missing and estimated figures explicit.
 * @param enrollment - Trial enrollment
 * @returns e.g. "40 participants (estimated)"
 */
export function formatEnrollment(enrollment: Trial['enrollment']): string {
  if (enrollment.count === null) return 'Not reported'
  const people = `${formatNumber(enrollment.count)} ${enrollment.count === 1 ? 'participant' : 'participants'}`
  return enrollment.estimated ? `${people} (estimated)` : people
}

/**
 * Describes the age range a trial accepts.
 * @param min - Minimum age
 * @param max - Maximum age
 * @returns e.g. "18 years and older"
 */
export function formatAgeRange(min: string | null, max: string | null): string {
  const text = (age: string) => age.toLowerCase()
  if (min && max) return `${text(min)} to ${text(max)}`
  if (min) return `${text(min)} and older`
  if (max) return `Up to ${text(max)}`
  return 'No age limits listed'
}

/**
 * Describes which sexes a trial accepts.
 * @param sex - Registry value
 * @returns Readable description
 */
export function formatSex(sex: string | null): string {
  if (sex === 'ALL') return 'All sexes'
  if (sex === 'FEMALE') return 'Female only'
  if (sex === 'MALE') return 'Male only'
  return 'Sex not reported'
}

/** A paragraph, or one item of a bulleted or numbered list, in registry text. */
export type TextBlock =
  | { kind: 'paragraph'; text: string }
  | { kind: 'item'; text: string; nested: boolean; number: number | null }

/**
 * Splits registry text into paragraphs and list items. Sponsors write lists in Markdown
 * ("* item", "  * sub-item", "1. item"); an indented line after an item continues it.
 * @param text - Registry text
 * @returns Blocks in reading order
 */
export function parseRegistryText(text: string): TextBlock[] {
  const blocks: TextBlock[] = []
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    const item = /^(\s*)(?:[*-]|(\d+)\.)\s+(.*)$/.exec(line)
    const last = blocks.at(-1)
    if (item) {
      blocks.push({ kind: 'item', text: item[3], nested: item[1].length >= 2, number: item[2] ? Number(item[2]) : null })
    } else if (last?.kind === 'item' && /^\s/.test(line)) {
      last.text += `\n${line.trim()}`
    } else {
      blocks.push({ kind: 'paragraph', text: line.trim() })
    }
  }
  return blocks
}
