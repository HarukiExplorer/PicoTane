import {
  branchFor,
  gameIdPattern,
  gamesRepo,
  gamesRepoId,
  isActive,
  projectPattern,
  shaPattern,
} from '../shared/model.ts'
import type { GameMeta, Listing, Preview, PreviewPage, SiteConfig } from '../shared/model.ts'
import { metaSchema } from '../shared/validation.ts'
import { ApiError } from './contract.ts'
import type { BuildRequest, Source } from './contract.ts'

export const apiVersion = '2026-03-10'
export type GitRequest = <T>(path: string, body?: unknown) => Promise<T>
export function githubApi(token?: string): GitRequest {
  return async <T>(path: string, body?: unknown) => {
    const response = await fetch('https://api.github.com/repos/' + gamesRepo + '/' + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': apiVersion,
        'Content-Type': 'application/json',
        'User-Agent': 'PicoTane',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
      body: body ? JSON.stringify(body) : undefined,
    })
    if (!response.ok)
      throw new ApiError(response.status === 404 ? 404 : 502, 'GitHubから情報を取得できませんでした。')
    // GitHub may return an empty success body for a single-job rerun.
    const text = await response.text()
    return (text ? JSON.parse(text) : undefined) as T
  }
}

interface Ref {
  ref: string
  sha: string
  repo: { id: number } | null
}
interface Pull {
  number: number
  head: Ref
  base: Ref
  state: string
  draft?: boolean
  merged_at: string | null
}
function matchesGame(pr: Pull, id: string) {
  return (
    projectPattern.test(id) &&
    Number.isSafeInteger(pr.number) &&
    pr.number > 0 &&
    pr.head?.ref === branchFor(id) &&
    String(pr.head.repo?.id) === gamesRepoId &&
    pr.base?.ref === 'main' &&
    String(pr.base.repo?.id) === gamesRepoId &&
    shaPattern.test(pr.head.sha)
  )
}
interface Run {
  id: number
  event: string
  display_title: string
  head_branch: string
  path: string
  status: string
  conclusion: string | null
}
// The browser cannot choose the repository, workflow, target branch or generator.
export async function startGameRun(api: GitRequest, request: BuildRequest, checkOnly = false) {
  if (checkOnly && (request.engine !== 'template' || request.base))
    throw new Error('The connectivity check requires a fresh template')
  const result = await api<{ workflow_run_id: number }>('actions/workflows/generate.yml/dispatches', {
    ref: 'main',
    inputs: {
      task: request.task,
      request: JSON.stringify(request),
      ...(checkOnly ? { check_only: true } : {}),
    },
  })
  if (!Number.isSafeInteger(result.workflow_run_id) || result.workflow_run_id <= 0)
    throw new Error('Missing Actions run id')
  return String(result.workflow_run_id)
}

export async function readGameRun(api: GitRequest, run: string, task: string): Promise<Run | null> {
  if (!/^\d+$/.test(run)) throw new Error('Invalid Actions run id')
  const info = await api<Run>('actions/runs/' + run)
  if (
    String(info.id) !== run ||
    info.event !== 'workflow_dispatch' ||
    info.head_branch !== 'main' ||
    info.path !== '.github/workflows/generate.yml'
  )
    throw new ApiError(409, '制作依頼と実行結果が一致しません。')
  // Immediately after dispatch, GitHub briefly reports the workflow name before
  // resolving run-name. Do not consume job data until the task ID is present.
  if (info.status === 'queued' && info.conclusion === null && info.display_title === 'Make a game')
    return null
  if (info.display_title !== 'PicoTane / ' + task)
    throw new ApiError(409, '制作依頼と実行結果が一致しません。')
  return info
}

interface Tree {
  truncated: boolean
  tree: Array<{ type: string; path: string; sha: string }>
}

function publicFile(id: string, sha: string, name: string) {
  if (!shaPattern.test(sha) || !gameIdPattern.test(id)) throw new ApiError(404, '不正な参照です。')
  return 'https://raw.githubusercontent.com/' + gamesRepo + '/' + sha + '/games/' + id + '/' + name
}

function listing(id: string, revision: string, meta: GameMeta): Listing {
  return {
    ...meta,
    id,
    revision,
    source: publicFile(id, revision, 'game.js'),
    cover: publicFile(id, revision, 'cover.webp'),
  }
}

export function githubLibrary(api: GitRequest, config: SiteConfig): Source {
  let previous = new Map<string, { blob: string; meta: GameMeta }>()
  let cache: { time: number; sha: string; entries: Listing[] } | undefined
  let loading: Promise<Listing[]> | undefined

  async function readMeta(id: string, sha: string) {
    const response = await api<{ encoding: string; content: string }>(
      'contents/games/' + id + '/game.json?ref=' + sha,
    )
    if (response.encoding !== 'base64' || response.content.length > 6200)
      throw new Error('Invalid metadata size')
    const raw = Uint8Array.from(atob(response.content.replace(/\s+/g, '')), (c) => c.charCodeAt(0))
    if (raw.byteLength > 4096) throw new Error('Invalid metadata size')
    return metaSchema.parse(JSON.parse(new TextDecoder().decode(raw)))
  }

  // Only metadata is immutable. Check PR state, membership and the latest
  // commit on every visit, even when rendering an already saved preview.
  const snapshots = new Map<string, Promise<GameMeta>>()
  async function snapshot(id: string, sha: string, pr: Pull): Promise<Preview> {
    const key = id + '/' + sha
    let pending = snapshots.get(key)
    if (!pending) {
      if (snapshots.size >= 96) snapshots.delete(snapshots.keys().next().value!)
      pending = readMeta(id, sha)
      snapshots.set(key, pending)
      pending.catch(() => {
        if (snapshots.get(key) === pending) snapshots.delete(key)
      })
    }
    return { ...listing(id, sha, await pending), pr: pr.number, latest: pr.head.sha }
  }

  async function previews(page: number): Promise<PreviewPage> {
    const size = 12
    const pulls = await api<Pull[]>(
      'pulls?state=open&base=main&sort=updated&direction=desc&per_page=' + size + '&page=' + page,
    )
    const candidates = pulls.flatMap((pr) => {
      const id = pr.head?.ref?.split('/')[1]
      return pr.state === 'open' && !pr.merged_at && !pr.draft && id && matchesGame(pr, id)
        ? [{ id, pr }]
        : []
    })
    const games: Preview[] = []
    // Bound concurrent GitHub CLI processes. A missing or malformed game
    // must not hide the independent, valid submissions on the same page.
    for (let i = 0; i < candidates.length; i += 4) {
      const results = await Promise.allSettled(
        candidates.slice(i, i + 4).map(({ id, pr }) => snapshot(id, pr.head.sha, pr)),
      )
      for (const result of results) if (result.status === 'fulfilled') games.push(result.value)
    }
    return { games, skipped: candidates.length - games.length, more: pulls.length === size }
  }

  async function load() {
    const {
      object: { sha },
    } = await api<{ object: { sha: string } }>('git/ref/heads/main')
    if (!shaPattern.test(sha)) throw new Error('Invalid main commit')
    if (sha === cache?.sha) {
      cache.time = Date.now()
      return cache.entries
    }
    const tree = await api<Tree>('git/trees/' + sha + '?recursive=1')
    if (tree.truncated) throw new ApiError(503, '作品一覧を取得できませんでした。')
    const items = tree.tree.filter(
      (entry) => entry.type === 'blob' && /^games\/[a-z0-9-]{3,48}\/game\.json$/.test(entry.path),
    )
    const fresh = new Map<string, { blob: string; meta: GameMeta }>()
    const entries: Listing[] = []
    for (let i = 0; i < items.length; i += 5) {
      await Promise.all(
        items.slice(i, i + 5).map(async (file) => {
          const id = file.path.split('/')[1]
          if (!gameIdPattern.test(id)) return
          const old = previous.get(id)
          const meta = old?.blob === file.sha ? old.meta : await readMeta(id, sha)
          fresh.set(id, { blob: file.sha, meta })
          entries.push(listing(id, sha, meta))
        }),
      )
    }
    previous = fresh
    entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))
    cache = { sha, entries, time: Date.now() }
    return entries
  }
  async function list() {
    if (cache && Date.now() - cache.time < 60000) return cache.entries
    if (!loading)
      loading = load().finally(() => {
        loading = undefined
      })
    return loading
  }

  async function pullFor(id: string, number?: number): Promise<Pull> {
    const head = branchFor(id)
    const result = number
      ? await api<Pull>('pulls/' + number)
      : (
          await api<Pull[]>(
            'pulls?state=all&base=main&head=' + encodeURIComponent(gamesRepo.split('/')[0] + ':' + head),
          )
        )[0]
    if (!result || !matchesGame(result, id) || (number !== undefined && result.number !== number)) {
      throw new ApiError(404, 'この作品のプルリクエストが見つかりません。')
    }
    return result
  }
  // Only a successful development job with its original unexpired artifact
  // can be saved again. Resolve the job ID on the server, never from the client.
  async function failedSubmit(run: string) {
    const { jobs } = await api<{
      jobs: Array<{ id: number; run_id: number; name: string; conclusion: string | null }>
    }>('actions/runs/' + run + '/jobs')
    if (!jobs.some((j) => String(j.run_id) === run && j.name === 'develop' && j.conclusion === 'success'))
      return
    const job = jobs.find(
      (j) => String(j.run_id) === run && j.name === 'submit' && j.conclusion === 'failure',
    )
    if (!job || !Number.isSafeInteger(job.id) || job.id <= 0) return
    const { artifacts } = await api<{
      artifacts: Array<{ name: string; expired: boolean }>
    }>('actions/runs/' + run + '/artifacts')
    if (artifacts.some((a) => a.name === 'game' && a.expired === false)) return job.id
  }
  return {
    config,
    list,
    previews,
    async retrySave(project) {
      const { run, request } = project
      if (config.mode !== 'live' || !run || !project.retrySave || project.status !== 'failed')
        throw new ApiError(409, '保存を再試行できません。')
      const info = await readGameRun(api, run, request.task)
      const job = info?.status === 'completed' && info.conclusion === 'failure' && (await failedSubmit(run))
      if (!job) throw new ApiError(409, '保存状況が変わりました。制作状況を再確認してください。')
      await api('actions/jobs/' + job + '/rerun', {})
    },
    async preview(id, sha) {
      const pr = await pullFor(id)
      if (pr.head.sha !== sha) {
        const history = await api<{ sha: string }[]>('pulls/' + pr.number + '/commits?per_page=100')
        if (!history.some((commit) => commit.sha === sha))
          throw new ApiError(404, 'このコミットは試遊対象に含まれていません。')
      }
      return snapshot(id, sha, pr)
    },
    async submit(request) {
      if (request.base) {
        const pr = await pullFor(request.id)
        if (pr.state !== 'open' || pr.head.sha !== request.base)
          throw new ApiError(409, 'GitHubの最新の版を開き直してください。')
      }
      return startGameRun(api, request)
    },
    async check(project) {
      const { id, request, run } = project
      if (isActive(project.status) || project.status === 'failed') {
        if (!run || !/^\d+$/.test(run)) return { status: 'failed', error: '実行IDが見つかりません。' }
        const info = await readGameRun(api, run, request.task)
        if (!info) return { status: 'queued' }
        if (info.status !== 'completed') {
          if (info.status !== 'in_progress') return { status: 'queued' }
          const { jobs } = await api<{
            jobs: { name: string; status: string; steps?: { name: string; status: string }[] }[]
          }>('actions/runs/' + run + '/jobs')
          // GitHub returns pending for future steps and queued for jobs.
          const started = (status: string) => status === 'in_progress' || status === 'completed'
          if (jobs.some((job) => job.name === 'submit' && started(job.status))) return { status: 'saving' }
          return {
            status: jobs.some(
              (job) =>
                job.name === 'develop' &&
                job.steps?.some((s) => s.name === 'Playtest' && started(s.status)),
            )
              ? 'testing'
              : 'coding',
          }
        }
        if (info.conclusion === 'failure' && (await failedSubmit(run)))
          return {
            status: 'failed',
            retrySave: true,
            error:
              '制作と動作確認は完了しました。作成済みのゲームを使ってGitHubへの保存だけをやり直せます。',
          }
        if (info.conclusion !== 'success')
          return {
            status: 'failed',
            error: 'GitHub Actionsで制作が完了しませんでした。実行結果を確認してください。',
          }
      }
      const pr = await pullFor(id, project.pr)
      if (pr.state === 'closed' && !pr.merged_at) return { status: 'closed', pr: pr.number }
      const sha = pr.head.sha
      if (request.base === sha && (isActive(project.status) || project.status === 'failed'))
        return { status: 'saving', pr: pr.number }
      let version
      if (project.versions[0]?.sha !== sha) {
        const commit = await api<{
          message: string
          parents: { sha: string }[]
          committer: { date: string }
        }>('git/commits/' + sha)
        if (
          !commit.message.trim().endsWith('[task ' + request.task + ']') ||
          (request.base && commit.parents[0]?.sha !== request.base)
        )
          return {
            status: 'failed',
            error: '試遊の対象と依頼した版が一致しません。GitHubで状態を確認してください。',
          }
        version = { sha, meta: await readMeta(id, sha), savedAt: commit.committer.date }
      }
      if (pr.merged_at) {
        if (cache && cache.time < Date.parse(pr.merged_at)) cache.time = 0
        const live = (await list()).some((game) => game.id === id)
        return { status: live ? 'published' : 'merged', pr: pr.number, version }
      }
      return { status: 'review', pr: pr.number, version }
    },
  }
}
