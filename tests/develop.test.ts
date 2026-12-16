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
    expect((await develop(task, vi.fn())).code).toBe(code + '\n')
    await expect(develop(task, vi.fn())).rejects.toThrow()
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
