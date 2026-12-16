import { describe, expect, it } from 'vitest'
import { branchFor, maxCodeBytes, previewPath, randomId } from '../shared/model.ts'
import { metaSchema, revisionSchema, submissionSchema, validateCode } from '../shared/validation.ts'

const author = { name: 'テストさん', avatar: 1 }
const idea = '月の上でジャンプ'
const id = randomId()
const sha = 'abcdef0123'.repeat(4)

describe('Browser to GitHub contract', () => {
  it('only accepts a generated identifier and a bounded human idea', () => {
    expect(submissionSchema.parse({ id, idea, author }).idea).toBe(idea)
    for (const patch of [{ id: '../main' }, { idea: ' ' }, { idea: '猫'.repeat(501) }, { ref: 'main' }]) {
      expect(submissionSchema.safeParse({ id, idea, author, ...patch }).success).toBe(false)
    }
    expect(branchFor(id)).toMatch(/^games\/[0-9a-f]{24}$/)
  })

  it('binds each preview and revision to an immutable commit', () => {
    expect(previewPath(id, sha)).toBe('/preview/' + id + '/' + sha)
    expect(revisionSchema.safeParse({ idea, base: sha }).success).toBe(true)
    for (const base of ['main', 'refs/heads/main', 'abc', 'x'.repeat(40)]) {
      expect(() => previewPath(id, base)).toThrow()
      expect(revisionSchema.safeParse({ idea, base }).success).toBe(false)
    }
  })

  it('rejects injected source fields and multi-line metadata', () => {
    const meta = {
      title: '星',
      genre: 'action',
      description: idea,
      controls: 'タップ',
      author,
      createdAt: new Date().toISOString(),
    }
    expect(metaSchema.parse(meta)).toEqual(meta)
    expect(metaSchema.safeParse({ ...meta, source: 'elsewhere' }).success).toBe(false)
    expect(metaSchema.safeParse({ ...meta, title: 'a\nb' }).success).toBe(false)
  })
})

describe('Game program shape', () => {
  it('parses without invoking a game', () => {
    const code = 'function createGame(api) { throw new Error("should never run") }'
    expect(validateCode(code)).toBe(code)
  })
  it.each([
    '',
    'import "x"',
    '/* unexpected prefix */ function createGame(api) {}',
    'function /* wrong header */ createGame(api) {}',
    'old()',
    'function createGame(api) {} extra()',
    'function createGame()',
    'async function createGame(api) {}',
    'あ'.repeat(maxCodeBytes / 2),
  ])('rejects invalid source %#', (source) => {
    expect(() => validateCode(source)).toThrow()
  })
})
