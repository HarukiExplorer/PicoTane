import { describe, expect, it, vi } from 'vitest'
import { githubLibrary, startGameRun, type GitRequest } from '../server/github'
import { type BuildRequest, type RecordData } from '../server/contract'
import { branchFor, gamesRepo, gamesRepoId, randomId } from '../shared/model'
import { enableReviewedMerge, publishBranch, type WriteApi } from '../scripts/pull-request'

// A one-pixel WebP, with its full first chunk.
const cover = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64')

const task: BuildRequest = {
  id: randomId(),
  task: randomId(),
  base: null,
  engine: 'template',
  createdAt: new Date().toISOString(),
  author: { name: '空', avatar: 6 },
  idea: '空の旅',
}
const branch = branchFor(task.id)
const revision = '0'.repeat(40)
const head = '1'.repeat(40)
const repository = { id: Number(gamesRepoId) }
const pr = {
  head: { sha: head, ref: branch, repo: repository },
  base: { ref: 'main', repo: repository },
  state: 'open',
  number: 7,
  node_id: 'pr-id',
  body: null,
}
const meta = {
  title: '空の旅',
  description: '空を飛ぼう',
  genre: 'action' as const,
  controls: 'タップ',
  author: task.author,
  createdAt: task.createdAt,
}
const response = { encoding: 'base64', content: Buffer.from(JSON.stringify(meta)).toString('base64') }
const draft = { meta, code: 'function createGame(api) { return function tick(dt) {} }' }
const project: RecordData = {
  id: task.id,
  author: task.author,
  request: task,
  ownerHash: 'private',
  status: 'queued',
  run: '88',
  versions: [],
  createdAt: task.createdAt,
  updatedAt: task.createdAt,
}
const run = {
  id: 88,
  event: 'workflow_dispatch',
  display_title: 'PicoTane / ' + task.task,
  head_branch: 'main',
  path: '.github/workflows/generate.yml',
  status: 'completed',
  conclusion: 'success',
}
const mock = (fn: (key: string) => unknown) => {
  const api = vi.fn(async (path: string) => fn(path))
  return { api, source: githubLibrary(api as GitRequest, { mode: 'live', engine: 'template' }) }
}
describe('GitHub bridge', () => {
  it('dispatches only the trusted workflow on main, without browser credentials', async () => {
    const { api, source } = mock(() => ({ workflow_run_id: 88 }))
    expect(await source.submit(task)).toBe('88')
    expect(api).toHaveBeenCalledWith('actions/workflows/generate.yml/dispatches', {
      ref: 'main',
      inputs: { task: task.task, request: JSON.stringify(task) },
    })
  })
  it('uses the production dispatch contract in check-only mode and never spends AI credits', async () => {
    const api = vi.fn().mockResolvedValue({ workflow_run_id: 88 })
    await expect(startGameRun(api, { ...task, engine: 'ai' }, true)).rejects.toThrow()
    await expect(startGameRun(api, { ...task, base: head }, true)).rejects.toThrow()
    expect(api).not.toHaveBeenCalled()
    await expect(startGameRun(api, task, true)).resolves.toBe('88')
    expect(api).toHaveBeenCalledWith('actions/workflows/generate.yml/dispatches', {
      ref: 'main',
      inputs: { task: task.task, request: JSON.stringify(task), check_only: true },
    })
  })
  it('waits for the assigned run title without re-dispatching or reading unverified jobs', async () => {
    const pending = { ...run, status: 'queued', conclusion: null, display_title: 'Make a game' }
    let named = false
    const { api, source } = mock((path) => {
      if (path === 'actions/runs/88')
        return named ? { ...run, status: 'in_progress', conclusion: null } : pending
      if (path === 'actions/runs/88/jobs' && named) return { jobs: [] }
      throw new Error('Unexpected request')
    })
    expect(await source.check(project)).toEqual({ status: 'queued' })
    expect(api).toHaveBeenCalledOnce()
    named = true
    expect(await source.check(project)).toEqual({ status: 'coding' })
    expect(api.mock.calls.map(([path]) => path)).toEqual([
      'actions/runs/88',
      'actions/runs/88',
      'actions/runs/88/jobs',
    ])
  })
  it('only tolerates a temporary title for a matching queued run', async () => {
    for (const patch of [
      { status: 'in_progress' },
      { status: 'completed', conclusion: 'success' },
      { id: 999 },
      { event: 'push' },
      { head_branch: 'dev' },
      { path: 'other.yml' },
      { display_title: 'PicoTane / unrelated' },
    ]) {
      const { source } = mock(() => ({
        ...run,
        status: 'queued',
        conclusion: null,
        display_title: 'Make a game',
        ...patch,
      }))
      await expect(source.check(project)).rejects.toThrow('制作依頼と実行結果が一致しません。')
    }
  })
  it('does not treat an unrelated or stale run as success', async () => {
    for (const patch of [
      { event: 'push' },
      { head_branch: branch },
      { id: 7 },
      { path: 'wrong.yml' },
      { display_title: 'other' },
    ]) {
      const { source } = mock(() => ({ ...run, ...patch }))
      await expect(source.check(project)).rejects.toThrow()
    }
  })
  it('maps actual Actions steps to browser progress', async () => {
    const { source } = mock((path) =>
      path.endsWith('jobs')
        ? {
            jobs: [
              {
                name: 'develop',
                status: 'in_progress',
                steps: [{ name: 'Playtest', status: 'in_progress' }],
              },
            ],
          }
        : { ...run, status: 'in_progress' },
    )
    expect(await source.check(project)).toEqual({ status: 'testing' })
  })
  it('binds an action to a specific PR commit and reads that version', async () => {
    const { api, source } = mock((path) => {
      if (path.startsWith('actions/runs')) return run
      if (path.startsWith('pulls?')) return [pr]
      if (path.startsWith('git/commits/'))
        return { message: 'new [task ' + task.task + ']', committer: { date: task.createdAt } }
      if (path.startsWith('contents/')) return response
      throw new Error('Unexpected path')
    })
    const result = await source.check(project)
    expect(result).toMatchObject({ status: 'review', pr: 7, version: { sha: head, meta } })
    expect(api).toHaveBeenCalledWith('contents/' + branch + '/game.json?ref=' + head)
    const preview = await source.preview(task.id, head)
    expect(preview.source).toEqual(
      'https://raw.githubusercontent.com/' + gamesRepo + '/' + head + '/' + branch + '/game.js',
    )
  })
  it('refuses an unknown SHA, a fork or a non-main target even when the id looks valid', async () => {
    const { source } = mock((path) => (path.startsWith('pulls?') ? [pr] : []))
    await expect(source.preview(task.id, revision)).rejects.toThrow()
    for (const wrong of [
      { ...pr, head: { ...pr.head, repo: { id: 7 } } },
      { ...pr, base: { ...pr.base, ref: 'other' } },
    ]) {
      const { source } = mock(() => [wrong])
      await expect(source.preview(task.id, head)).rejects.toThrow()
    }
  })
  it('plays an earlier commit from the same pull request', async () => {
    const { source } = mock((path) =>
      path.startsWith('pulls?') ? [pr] : path.endsWith('per_page=100') ? [{ sha: revision }] : response,
    )
    expect((await source.preview(task.id, revision)).revision).toBe(revision)
  })
  it('builds the gallery from main, independent of PR heads', async () => {
    const { api, source } = mock((path) => {
      if (path === 'git/ref/heads/main') return { object: { sha: revision } }
      if (path === 'git/trees/' + revision + '?recursive=1')
        return {
          truncated: false,
          tree: [{ type: 'blob', path: 'games/sky-cat/game.json', sha: revision }],
        }
      if (path === 'contents/games/sky-cat/game.json?ref=' + revision) return response
      throw new Error(path)
    })
    expect((await source.list())[0]).toMatchObject({ revision, id: 'sky-cat' })
    expect(await source.list()).toHaveLength(1)
    expect(api).toHaveBeenCalledTimes(3)
  })
})

describe('PR creation', () => {
  it('writes exactly one game on a new branch and includes a pinned playtest URL', async () => {
    const calls: Array<{ path: string; method: string; body: any }> = []
    const api = async (path: string, method = 'GET', body?: unknown) => {
      calls.push({ path, method, body })
      if (method === 'GET' && (path.startsWith('pulls?') || path.startsWith('git/matching-refs'))) return []
      if (path === 'git/ref/heads/main') return { object: { sha: revision } }
      if (path === 'git/commits/' + revision) return { tree: { sha: revision } }
      if (path === 'pulls') return pr
      return { sha: head }
    }
    await publishBranch(api as WriteApi, task, draft, cover, '')
    expect(
      calls.find((c) => c.path === 'git/trees')?.body.tree.map((f: { path: string }) => f.path),
    ).toEqual([branch + '/game.js', branch + '/game.json', branch + '/cover.webp'])
    expect(calls.find((c) => c.path === 'git/refs')?.body).toEqual({
      sha: head,
      ref: 'refs/heads/' + branch,
    })
    expect(calls.at(-1)?.body).toMatchObject({
      base: 'main',
      head: branch,
      body: expect.stringContaining('/preview/' + task.id + '/' + head),
    })
    expect(calls.at(-1)?.body.body).not.toContain(task.idea)
  })
  it('validates the preview URL and rejects truncated covers before making any remote change', async () => {
    const api = vi.fn()
    await expect(publishBranch(api, task, draft, cover, 'http://example.org/')).rejects.toThrow(/origin/)
    const partial = Buffer.from(cover.subarray(0, 24))
    partial.writeUInt32LE(partial.length - 8, 4)
    await expect(publishBranch(api, task, draft, partial, '')).rejects.toThrow(/cover/)
    expect(api).not.toHaveBeenCalled()
  })
  it('reuses the saved commit when retrying a job interrupted before PR creation', async () => {
    const api = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ ref: 'refs/heads/' + branch, object: { sha: head } }])
      .mockResolvedValueOnce({ message: 'Add game [task ' + task.task + ']' })
      .mockResolvedValueOnce(pr)
    await expect(publishBranch(api, task, draft, cover, '')).resolves.toMatchObject({ sha: head, pr })
    expect(api.mock.calls.filter(([, method]) => method)).toEqual([
      ['pulls', 'POST', expect.objectContaining({ head: branch, base: 'main' })],
    ])
  })
  it('never writes a stale edit or reopens a closed game', async () => {
    const api = vi
      .fn()
      .mockResolvedValueOnce([pr])
      .mockResolvedValueOnce([{ ref: 'refs/heads/' + branch, object: { sha: head } }])
      .mockResolvedValueOnce({ message: 'A different build' })
      .mockResolvedValueOnce([{ ...pr, state: 'closed' }])
    await expect(publishBranch(api, { ...task, base: revision }, draft, cover, '')).rejects.toThrow(
      /different head/,
    )
    await expect(publishBranch(api, { ...task, base: head }, draft, cover, '')).rejects.toThrow(
      /closed game/,
    )
    expect(api.mock.calls.filter(([, method]) => method)).toHaveLength(0)
  })
  it('does not request auto-merge for a PR with no required review', async () => {
    const api = vi
      .fn()
      .mockResolvedValueOnce([
        {
          type: 'pull_request',
          parameters: { require_code_owner_review: true, dismiss_stale_reviews_on_push: true },
        },
        { type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'verify' }] } },
      ])
      .mockResolvedValueOnce({
        data: { node: { headRefOid: head, viewerCanEnableAutoMerge: true, reviewDecision: null } },
      })
    await expect(enableReviewedMerge(api, pr)).resolves.toBe(false)
    expect(api).toHaveBeenCalledTimes(2)
  })
  it('checks the native owner request for a blocked PR when GitHub returns a null review decision', async () => {
    const owner = { asCodeOwner: true, requestedReviewer: { login: gamesRepo.split('/')[0] } }
    const state = {
      headRefOid: head,
      viewerCanEnableAutoMerge: true,
      reviewDecision: null,
      mergeStateStatus: 'BLOCKED',
      reviewRequests: { nodes: [owner] },
    }
    const run = async (patch: object, stale = true) => {
      const api = vi
        .fn()
        .mockResolvedValueOnce([
          {
            type: 'pull_request',
            parameters: { require_code_owner_review: true, dismiss_stale_reviews_on_push: stale },
          },
          {
            type: 'required_status_checks',
            parameters: { required_status_checks: [{ context: 'verify' }] },
          },
        ])
        .mockResolvedValueOnce({ data: { node: { ...state, ...patch } } })
        .mockResolvedValueOnce({
          data: { enablePullRequestAutoMerge: { pullRequest: { number: pr.number } } },
        })
      const enabled = await enableReviewedMerge(api, pr)
      return { api, enabled }
    }
    const { api, enabled } = await run({})
    expect(enabled).toBe(true)
    expect(api.mock.calls[2][2].variables).toEqual({ id: pr.node_id, sha: head })
    for (const patch of [
      { headRefOid: revision },
      { reviewDecision: 'CHANGES_REQUESTED' },
      { mergeStateStatus: 'CLEAN' },
      { viewerCanEnableAutoMerge: false },
      { reviewRequests: { nodes: [] } },
      { reviewRequests: { nodes: [{ ...owner, asCodeOwner: false }] } },
      { reviewRequests: { nodes: [{ ...owner, requestedReviewer: { login: 'other' } }] } },
    ]) {
      const result = await run(patch)
      expect(result.enabled).toBe(false)
      expect(result.api).toHaveBeenCalledTimes(2)
    }
    const result = await run({}, false)
    expect(result.enabled).toBe(false)
    expect(result.api).toHaveBeenCalledOnce()
  })
  it('rechecks temporary mergeability on the same commit before scheduling a single merge', async () => {
    const api = vi
      .fn()
      .mockResolvedValueOnce([
        {
          type: 'pull_request',
          parameters: { require_code_owner_review: true, dismiss_stale_reviews_on_push: true },
        },
        { type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'verify' }] } },
      ])
      .mockResolvedValueOnce({ data: { node: { headRefOid: head, mergeStateStatus: 'UNKNOWN' } } })
      .mockResolvedValueOnce({
        data: {
          node: {
            headRefOid: head,
            mergeStateStatus: 'BLOCKED',
            viewerCanEnableAutoMerge: true,
            reviewDecision: 'REVIEW_REQUIRED',
          },
        },
      })
      .mockResolvedValueOnce({
        data: { enablePullRequestAutoMerge: { pullRequest: { number: pr.number } } },
      })
    vi.useFakeTimers()
    try {
      const check = enableReviewedMerge(api, pr)
      await vi.runAllTimersAsync()
      expect(await check).toBe(true)
      expect(api.mock.calls[1]).toEqual(api.mock.calls[2])
      expect(api).toHaveBeenCalledTimes(4)
    } finally {
      vi.useRealTimers()
    }
  })
  it('will not enable auto-merge unless native GitHub protections apply', async () => {
    const api = vi.fn().mockResolvedValue([])
    expect(await enableReviewedMerge(api, pr)).toBe(false)
    expect(api).toHaveBeenCalledOnce()
    const locked = vi
      .fn()
      .mockResolvedValueOnce([
        {
          type: 'pull_request',
          parameters: { require_code_owner_review: true, dismiss_stale_reviews_on_push: true },
        },
        { type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'verify' }] } },
      ])
      .mockResolvedValueOnce({
        data: {
          node: { headRefOid: head, viewerCanEnableAutoMerge: true, reviewDecision: 'REVIEW_REQUIRED' },
        },
      })
      .mockResolvedValueOnce({
        data: { enablePullRequestAutoMerge: { pullRequest: { number: pr.number } } },
      })
    expect(await enableReviewedMerge(locked, pr)).toBe(true)
    expect(locked.mock.calls[2][2].variables).toEqual({ id: pr.node_id, sha: head })
  })
})
