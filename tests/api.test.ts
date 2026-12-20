import { describe, expect, it, vi } from 'vitest'
import { createApi } from '../server/api'
import type { Progress, RecordData, Source } from '../server/contract'
import { randomId } from '../shared/model'

const author = { name: 'みずき', avatar: 0 }
const idea = '宇宙で星を集めたい'
const sha = 'a'.repeat(40)
const when = '2026-12-01T12:30:00.000Z'
const version = {
  sha,
  savedAt: when,
  meta: {
    title: '星の旅',
    genre: 'arcade' as const,
    description: '星集め',
    controls: 'タップ',
    createdAt: when,
    author,
  },
}
const origin = 'https://app.example'

it('exposes the review list only in GitHub mode, with bounded page input and no editing key', async () => {
  const result = { games: [], more: false, skipped: 0 }
  const { request, source } = setup(true)
  source.previews = vi.fn(async () => result)
  expect(await (await request('previews', undefined, '')).json()).toEqual(result)
  expect(source.previews).toHaveBeenCalledWith(1)
  for (const page of ['0', '-1', 'x', '3.4', '10000', '1%26ref%3Dtest']) {
    expect((await request('previews?page=' + page)).status).toBe(400)
  }
  for (const mode of ['read-only', 'local'] as const) {
    source.config.mode = mode
    expect((await request('previews')).status).toBe(404)
  }
  expect(source.previews).toHaveBeenCalledTimes(1)
})
function setup(live = false) {
  const jobs = new Map<string, RecordData>()
  const source: Source = {
    config: { mode: live ? 'live' : 'local', engine: 'template' },
    list: vi.fn(async () => []),
    preview: vi.fn(),
    submit: vi.fn(async () => '1'),
    check: vi.fn(async (): Promise<Progress> => ({ status: 'review', version })),
    decide: vi.fn(),
  }
  const handler = createApi(source, {
    async load(id) {
      return structuredClone(jobs.get(id))
    },
    async save(p) {
      jobs.set(p.id, structuredClone(p))
    },
  })
  const request = (route: string, data?: unknown, owner = 'a', site = origin) =>
    handler(
      new Request(origin + '/api/' + route, {
        method: data ? 'POST' : 'GET',
        headers: {
          ...(owner ? { Authorization: 'Bearer ' + owner.repeat(64) } : {}),
          Origin: site,
          'Content-Type': 'application/json',
        },
        body: data ? JSON.stringify(data) : undefined,
      }),
    )
  const id = randomId()
  const send = () => request('projects', { id, idea, author })
  return { id, source, request, send, jobs, route: 'projects/' + id }
}

describe('studio API', () => {
  it('makes simultaneous creates idempotent and keeps the edit capability and idea private', async () => {
    const { send, source, request, route, id, jobs } = setup()
    const [a, b] = await Promise.all([send(), send()])
    expect([a.status, b.status]).toEqual([202, 200])
    expect(source.submit).toHaveBeenCalledOnce()
    expect(await a.json()).toMatchObject({ id, idea, owner: true })
    const job = jobs.get(id)!
    expect(job.ownerHash).not.toBe('a'.repeat(64))
    const other = await request(route, undefined, 'b')
    const data = await other.json()
    expect(data).toMatchObject({ owner: false, status: 'review' })
    for (const key of ['idea', 'request', 'ownerHash']) expect(data).not.toHaveProperty(key)
    expect((await request('projects', { id, idea, author }, 'b')).status).toBe(409)
    expect((await request(route + '/review', { sha, action: 'approve' }, 'b')).status).toBe(403)
    expect((await request(route + '/revise', { base: sha, idea }, 'b')).status).toBe(403)
  })

  it('rejects wrong origin, invalid tokens, oversized input and branch control fields', async () => {
    const { id, source, request } = setup()
    const payload = { id, author, idea }
    expect((await request('projects', payload, 'a', 'https://other.example')).status).toBe(403)
    expect((await request('projects', payload, '')).status).toBe(401)
    expect((await request('projects', { ...payload, idea: '字'.repeat(3000) })).status).toBe(413)
    expect((await request('projects', { ...payload, branch: 'main' })).status).toBe(400)
    expect((await request('projects', { ...payload, engine: 'ai' })).status).toBe(400)
    expect(source.submit).not.toHaveBeenCalled()
  })

  it('pins edits and approval to the most recent SHA', async () => {
    const { send, source, request, route } = setup()
    await send()
    await request(route)
    const stale = 'b'.repeat(40)
    expect((await request(route + '/review', { action: 'approve', sha: stale })).status).toBe(409)
    expect((await request(route + '/revise', { base: stale, idea })).status).toBe(409)
    expect((await request(route + '/revise', { base: sha, idea })).status).toBe(202)
    expect(source.submit).toHaveBeenCalledTimes(2)
    expect(source.decide).not.toHaveBeenCalled()
    expect((await request('preview/' + randomId() + '/main')).status).toBe(404)
    expect(source.preview).not.toHaveBeenCalled()
  })

  it('does not expose an approval endpoint for GitHub games', async () => {
    const { send, source, request, route } = setup(true)
    await send()
    expect((await request(route + '/review', { action: 'approve', sha })).status).toBe(403)
    expect(source.decide).not.toHaveBeenCalled()
  })

  it('pins a save retry to the owner and run, even across simultaneous requests', async () => {
    const { send, source, request, route } = setup(true)
    source.retrySave = vi.fn(async () => {})
    vi.mocked(source.check).mockResolvedValue({ status: 'failed', retrySave: true })
    await send()
    expect(await (await request(route)).json()).toMatchObject({ status: 'failed', retrySave: true })
    expect(await (await request(route, undefined, 'b')).json()).not.toHaveProperty('retrySave')
    const retry = route + '/retry-save'
    expect((await request(retry, { run: '1' }, 'b')).status).toBe(403)
    expect((await request(retry, { run: '2' })).status).toBe(409)
    expect((await request(retry, { run: '1', job: 89 })).status).toBe(400)
    expect((await request(route + '/revise', { base: null, idea })).status).toBe(409)
    const results = await Promise.all([request(retry, { run: '1' }), request(retry, { run: '1' })])
    expect(results.map((r) => r.status)).toEqual([202, 409])
    expect(await results[0].json()).toMatchObject({ status: 'saving', run: '1' })
    expect(source.submit).toHaveBeenCalledOnce()
    expect(source.retrySave).toHaveBeenCalledOnce()
  })
  it('records a failed dispatch without exposing its secret or input to guests, and supports retry', async () => {
    const { send, source, request, route } = setup()
    vi.mocked(source.submit).mockRejectedValueOnce(new Error('private upstream failure'))
    const result = await (await send()).json()
    expect(result.status).toBe('failed')
    expect(result.error).not.toContain('private')
    expect((await request(route + '/revise', { base: null, idea })).status).toBe(202)
  })

  it('does not accept an in-progress or previously rejected game for approval', async () => {
    const { send, source, request, route } = setup()
    vi.mocked(source.check).mockResolvedValueOnce({ status: 'testing' })
    await send()
    expect((await request(route + '/review', { sha, action: 'approve' })).status).toBe(409)
    expect((await request(route + '/review', { sha, action: 'close' })).status).toBe(200)
    expect((await request(route + '/review', { sha, action: 'approve' })).status).toBe(409)
    expect(source.decide).toHaveBeenCalledOnce()
  })
})
