import { afterEach, describe, it, expect, vi } from 'vitest'
import { develop } from '../scripts/develop'
import type { BuildRequest } from '../server/contract'
import { randomId } from '../shared/model'

const task: BuildRequest = {
  id: randomId(),
  task: randomId(),
  author: { name: 'みどり', avatar: 2 },
  idea: '自転車で冒険したい',
  base: null,
  createdAt: new Date().toISOString(),
  engine: 'ai',
}
const sample = {
  title: '風の旅',
  audio: { version: 1 as const, bgm: null, sfx: [] },
  genre: 'race' as const,
  description: '風を切って進もう',
  controls: 'タップで加速',
  code: 'function createGame(api) { return function tick(dt) {} }',
}
const { code, ...details } = sample
const previous = { meta: { ...details, author: task.author, createdAt: task.createdAt }, code }
const result = (content: unknown) =>
  Response.json({
    status: 'completed',
    output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(content) }] }],
  })
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})
describe('generation', () => {
  it.each([undefined, '', '  '])(
    'defaults new games and revisions to Astra for OPENAI_MODEL=%j',
    async (model) => {
      vi.stubEnv('OPENAI_API_KEY', 'test-only-secret')
      vi.stubEnv('OPENAI_MODEL', model)
      const post = vi.fn().mockResolvedValueOnce(result(sample)).mockResolvedValueOnce(result(sample))
      vi.stubGlobal('fetch', post)
      await develop(task, vi.fn())
      await develop({ ...task, base: 'a'.repeat(40) }, async () => previous)
      expect(post).toHaveBeenCalledTimes(2)
      for (const [, init] of post.mock.calls) {
        expect(JSON.parse(init.body)).toMatchObject({
          model: 'gpt-6.3-astra',
          store: false,
          max_output_tokens: 11000,
          text: { format: { type: 'json_schema', strict: true } },
        })
      }
    },
  )
  it('honors the server model override and does not retry a rejected request on another model', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'test-only-secret')
    vi.stubEnv('OPENAI_MODEL', ' gpt-6.2-sol ')
    const post = vi.fn().mockResolvedValue(new Response('', { status: 403 }))
    vi.stubGlobal('fetch', post)
    await expect(develop(task, vi.fn())).rejects.toThrow('HTTP 403')
    expect(post).toHaveBeenCalledOnce()
    expect(JSON.parse(post.mock.calls[0][1].body).model).toBe('gpt-6.2-sol')
  })
  it('uses a structured AI response and supplies the exact prior code for an edit', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'test-only-secret')
    const post = vi.fn().mockResolvedValue(result(sample))
    vi.stubGlobal('fetch', post)
    const read = vi.fn().mockResolvedValue(previous)
    const base = 'c'.repeat(40)
    const draft = await develop({ ...task, base }, read)
    expect(read).toHaveBeenCalledWith(task.id, base)
    const [url, init] = post.mock.calls[0]
    expect(url).toBe('https://api.openai.com/v1/responses')
    const body = JSON.parse(init.body)
    expect(JSON.parse(body.input)).toMatchObject({ idea: task.idea, previous: { code: sample.code } })
    expect(body.text.format).toMatchObject({ type: 'json_schema', strict: true })
    expect(body.store).toBe(false)
    expect(init.body).not.toContain('test-only-secret')
    expect(draft.meta).toMatchObject({ title: sample.title, author: task.author })
  })
  it('keeps the player entry point first when a model includes a leading comment', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'test-only-secret')
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(result({ ...sample, code: '/* 遊び方 */\n' + code }))
        .mockResolvedValueOnce(result({ ...sample, code: 'anotherCall();\n' + code })),
    )
    expect((await develop(task, vi.fn())).code).toBe(
      'function createGame(api) {\n  return function tick(dt) {}\n}\n',
    )
    await expect(develop(task, vi.fn())).rejects.toThrow()
  })
  it('expands compact AI output for review and preserves valid games near the size limit', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'test-only-secret')
    const compact =
      'function createGame(api){let points=0;return dt=>{points+=dt;api.score(Math.floor(points))}}'
    const large = 'function createGame(api){return dt=>{' + 'api.score(0);'.repeat(3000) + '}}'
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(result({ ...sample, code: compact }))
        .mockResolvedValueOnce(result({ ...sample, code: large })),
    )
    const game = await develop(task, vi.fn())
    expect(game.code).toContain('\n    points += dt\n    api.score(Math.floor(points))\n')
    expect((await develop(task, vi.fn())).code).toBe(large + '\n')
  })
  it('reports a safe model ID and token counts, including incomplete generations', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'test-only-secret')
    const usage = {
      input_tokens: 1500,
      input_tokens_details: { cached_tokens: 1024 },
      output_tokens: 820,
      private_data: 'ignored',
    }
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          Response.json({ ...(await result(sample).json()), usage, model: 'gpt-6.3-astra' }),
        )
        .mockResolvedValueOnce(
          Response.json({ status: 'incomplete', usage, model: 'gpt-test\n::warning::invalid' }),
        ),
    )
    const report = vi.fn()
    await develop(task, vi.fn(), report)
    await expect(develop(task, vi.fn(), report)).rejects.toThrow()
    const counts = { input: 1500, cached: 1024, output: 820 }
    expect(report.mock.calls).toEqual([[{ ...counts, model: 'gpt-6.3-astra' }], [counts]])
  })
  it('does not trust malformed token counts or fail a valid game when usage is unavailable', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'test-only-secret')
    const payload = await result(sample).json()
    const report = vi.fn()
    for (const usage of [
      undefined,
      { input_tokens: 1, input_tokens_details: { cached_tokens: 2 }, output_tokens: 4 },
      { input_tokens: 'unexpected', input_tokens_details: { cached_tokens: 0 }, output_tokens: 4 },
    ]) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ ...payload, usage })))
      expect((await develop(task, vi.fn(), report)).meta.title).toBe(sample.title)
    }
    expect(report).not.toHaveBeenCalled()
  })
  it('rejects incomplete and invalid model output', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'test-only-secret')
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json({ status: 'incomplete' }))
        .mockResolvedValueOnce(result({ ...sample, code: 'invalid()' }))
        .mockResolvedValueOnce(result({ ...sample, author: { name: 'wrong' } })),
    )
    for (let i = 0; i < 3; i++) await expect(develop(task, vi.fn())).rejects.toThrow()
  })
  it('does not silently substitute templates for a failed AI request', async () => {
    vi.stubEnv('OPENAI_API_KEY', '')
    await expect(develop(task, vi.fn())).rejects.toThrow(/OPENAI_API_KEY/)
  })
  it('develops and revises offline, without network access', async () => {
    const post = vi.fn()
    vi.stubGlobal('fetch', post)
    const reader = vi.fn().mockResolvedValue(previous)
    const base = await develop({ ...task, engine: 'template' }, reader)
    expect(reader).toHaveBeenCalledWith('neon-drive', null)
    const edit = await develop(
      { ...task, engine: 'template', idea: 'もっとゆっくり', base: 'a'.repeat(40) },
      async (_, ref) => (ref ? base : previous),
    )
    expect(edit.code).toContain('speed:0.72')
    expect(edit.code.match(/template:/g)).toHaveLength(1)
    expect(post).not.toHaveBeenCalled()
  })
})
