import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Runs the inline guard from index.html, then reproduces what Google Translate does:
// React's text node gets swapped for <font><font>texto</font></font>.
const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8')
const guard = html.match(/<script>\s*(\/\/ Guard against browser translation[\s\S]*?)<\/script>/)?.[1]

describe('guard do tradutor do navegador (index.html)', () => {
  it('existe e roda antes do bundle', () => {
    expect(guard).toBeTruthy()
    new Function(guard!)()
    new Function(guard!)() // idempotente
  })

  it('removeChild/insertBefore não quebram quando o tradutor troca o nó de texto', () => {
    const parent = document.createElement('div')
    const text = document.createTextNode('Projects')
    const sibling = document.createElement('span')
    parent.append(text, sibling)

    // tradutor: embrulha o texto em <font>
    const font = document.createElement('font')
    parent.replaceChild(font, text)
    font.appendChild(text)

    expect(() => parent.removeChild(text)).not.toThrow()
    expect(font.contains(text)).toBe(false)

    const orphan = document.createTextNode('x')
    expect(() => parent.removeChild(orphan)).not.toThrow()

    const inner = document.createTextNode('ref')
    font.appendChild(inner)
    const fresh = document.createElement('b')
    expect(() => parent.insertBefore(fresh, inner)).not.toThrow()
    expect(fresh.nextSibling).toBe(font)
  })
})
