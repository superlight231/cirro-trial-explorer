import { parseRegistryText } from '../data/format.ts'
import type { TextBlock } from '../data/format.ts'

type Item = Extract<TextBlock, { kind: 'item' }>

/**
 * Shows sponsor-written text with its Markdown lists rendered as real lists.
 * @param props - Registry text, and an optional ID and class for the wrapper
 * @returns Paragraphs and lists
 */
export function RegistryText({ text, id, className }: { text: string; id?: string; className?: string }) {
  const groups: (TextBlock | Item[])[] = []
  for (const block of parseRegistryText(text)) {
    const last = groups.at(-1)
    if (block.kind === 'item' && Array.isArray(last)) last.push(block)
    else groups.push(block.kind === 'item' ? [block] : block)
  }

  return (
    <div id={id} className={`registry-text${className ? ` ${className}` : ''}`}>
      {groups.map((group, index) => {
        if (!Array.isArray(group)) return <p key={index}>{group.kind === 'paragraph' && group.text}</p>
        const List = group[0].number !== null ? 'ol' : 'ul'
        return (
          <List key={index}>
            {group.map((item, i) => (
              <li key={i} className={item.nested ? 'nested' : undefined} value={item.number ?? undefined}>
                {item.text}
              </li>
            ))}
          </List>
        )
      })}
    </div>
  )
}
