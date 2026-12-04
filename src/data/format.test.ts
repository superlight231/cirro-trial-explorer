import { describe, expect, it } from 'vitest'
import { isBefore, parseRegistryText } from './format.ts'

describe('isBefore', () => {
  it('only counts a month-only date as past once the whole month has passed', () => {
    expect(isBefore('2026-11', '2026-11-26')).toBe(false)
    expect(isBefore('2026-10', '2026-11-26')).toBe(true)
    expect(isBefore('2026-11-25', '2026-11-26')).toBe(true)
  })
})

describe('parseRegistryText', () => {
  it('turns Markdown bullets, sub-bullets and numbered items into list items', () => {
    const text = 'Inclusion Criteria:\n\n* Age 18 or older\n* Adequate blood counts:\n\n  * Hemoglobin ≥ 10 g/dL\n1. Signed consent\n\n   Given in writing'
    expect(parseRegistryText(text)).toEqual([
      { kind: 'paragraph', text: 'Inclusion Criteria:' },
      { kind: 'item', text: 'Age 18 or older', nested: false, number: null },
      { kind: 'item', text: 'Adequate blood counts:', nested: false, number: null },
      { kind: 'item', text: 'Hemoglobin ≥ 10 g/dL', nested: true, number: null },
      { kind: 'item', text: 'Signed consent\nGiven in writing', nested: false, number: 1 },
    ])
  })

  it('keeps plain text as paragraphs', () => {
    expect(parseRegistryText('First line.\nSecond line.')).toEqual([
      { kind: 'paragraph', text: 'First line.' },
      { kind: 'paragraph', text: 'Second line.' },
    ])
  })
})
