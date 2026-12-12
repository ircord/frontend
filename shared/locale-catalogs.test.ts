import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

// JSON.parse keeps only the last copy of a repeated key, so a duplicate silently
// hides the earlier text. Walk the source text instead to report every repeat.
function duplicateKeys(source: string): string[] {
  let index = 0
  const duplicates: string[] = []

  function skipSpace() {
    while (index < source.length && /\s/.test(source[index]!)) index++
  }

  function readString(): string {
    const start = index
    index++
    while (source[index] !== '"') index += source[index] === '\\' ? 2 : 1
    index++
    return JSON.parse(source.slice(start, index)) as string
  }

  function readValue(path: string[]) {
    skipSpace()
    const char = source[index]
    if (char === '{') {
      index++
      const seen = new Set<string>()
      skipSpace()
      if (source[index] === '}') {
        index++
        return
      }
      for (;;) {
        skipSpace()
        const key = readString()
        skipSpace()
        index++ // the colon
        if (seen.has(key)) duplicates.push([...path, key].join('.'))
        seen.add(key)
        readValue([...path, key])
        skipSpace()
        if (source[index++] === '}') return
      }
    }
    if (char === '[') {
      index++
      skipSpace()
      if (source[index] === ']') {
        index++
        return
      }
      for (;;) {
        readValue(path)
        skipSpace()
        if (source[index++] === ']') return
      }
    }
    if (char === '"') {
      readString()
      return
    }
    while (index < source.length && !/[\s,\]}]/.test(source[index]!)) index++
  }

  readValue([])
  return duplicates
}

test('duplicateKeys reports repeated keys with their path', () => {
  assert.deepEqual(duplicateKeys('{"a":{"b":"1","b":"2","c":[{"d":1,"d":2}]}}'), ['a.b', 'a.c.d'])
  assert.deepEqual(duplicateKeys('{"a":{"b":"1"},"c":{"b":"2"},"s":"x\\"y"}'), [])
})

test('locale catalogs have no duplicate keys', () => {
  const localesDir = fileURLToPath(new URL('../i18n/locales/', import.meta.url))
  const found: Record<string, string[]> = {}
  for (const file of readdirSync(localesDir, { recursive: true }).sort()) {
    if (!String(file).endsWith('.json')) continue
    const duplicates = duplicateKeys(readFileSync(`${localesDir}${file}`, 'utf8'))
    if (duplicates.length) found[String(file)] = duplicates
  }
  assert.deepEqual(found, {})
})
