import { z } from 'zod'
import type { Project } from '../shared/model.ts'
import { isActive, randomId, shaPattern } from '../shared/model.ts'
import { revisionSchema, submissionSchema } from '../shared/validation.ts'
import { ApiError, requestSchema } from './contract.ts'
import type { RecordData, Source, Store } from './contract.ts'

function json(value: unknown, status = 200) {
  return Response.json(value, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  })
}
const decisionSchema = z.strictObject({
  sha: z.string().regex(shaPattern),
  action: z.enum(['approve', 'close']),
})
const utf8 = new TextEncoder()
async function actor(request: Request) {
  const header = request.headers.get('Authorization')
  if (!header || !/^Bearer [a-f0-9]{64}$/.test(header)) return undefined
  const digest = await crypto.subtle.digest('SHA-256', utf8.encode(header.slice(7)))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}
async function readInput(request: Request) {
  if (request.headers.get('origin') !== new URL(request.url).origin)
    throw new ApiError(403, '同じサイトから操作してください。')
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json')
    throw new ApiError(415, 'JSON形式で送信してください。')
  const reader = request.body?.getReader()
  if (!reader) throw new ApiError(400, '入力がありません。')
  const output = new Uint8Array(8192)
  let size = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    if (size + value.length > output.length) {
      await reader.cancel()
      throw new ApiError(413, '入力が長すぎます。')
    }
    output.set(value, size)
    size += value.length
  }
  try {
    return JSON.parse(new TextDecoder().decode(output.subarray(0, size)))
  } catch {
    throw new ApiError(400, '入力内容を確認してください。')
  }
}

function publicData(p: RecordData, owner: boolean): Project {
  return {
    id: p.id,
    status: p.status,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    versions: p.versions,
    owner,
    pr: p.pr,
    run: p.run,
    error: p.error,
    ...(owner ? { idea: p.request.idea, retrySave: p.retrySave } : {}),
  }
}

// Both the local server and each Durable Object serialize mutations per project.
// On a retry the same browser can safely re-submit the initial project id.
export function createApi(source: Source, store: Store) {
  const pending = new Map<string, Promise<unknown>>()
  async function serial<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const task = (pending.get(id) ?? Promise.resolve()).catch(() => {}).then(fn)
    pending.set(id, task)
    try {
      return await task
    } finally {
      if (pending.get(id) === task) pending.delete(id)
    }
  }

  async function dispatch(p: RecordData) {
    p.updatedAt = new Date().toISOString()
    p.checkedAt = undefined
    p.status = 'queued'
    p.error = undefined
    p.retrySave = undefined
    p.run = undefined
    await store.save(p)
    try {
      p.run = await source.submit(p.request)
    } catch (error) {
      p.status = 'failed'
      p.error =
        error instanceof ApiError
          ? error.message
          : '制作を開始できませんでした。接続設定を確認して再試行してください。'
    }
    await store.save(p)
  }

  async function refresh(p: RecordData, force = false) {
    // A maintainer can rerun the failed submit job in GitHub Actions. Read
    // that same workflow again before allowing a new paid generation.
    const recheck = source.config.mode === 'live' && p.status === 'failed' && p.run
    if (!recheck && !isActive(p.status) && p.status !== 'review' && p.status !== 'merged') return
    const time = Date.now()
    const interval = source.config.mode === 'local' ? 150 : isActive(p.status) || recheck ? 3500 : 20000
    if (!force && time - (p.checkedAt || 0) < interval) return
    let result
    if (isActive(p.status) && time - Date.parse(p.updatedAt) > 20 * 60 * 1000) {
      // A final authoritative read permits completed jobs to be recovered after the browser was closed.
      try {
        result = await source.check(p)
      } catch {
        result = undefined
      }
      if (!result || isActive(result.status))
        result = {
          status: 'failed' as const,
          error: '制作がタイムアウトしました。もう一度お試しください。',
        }
    } else result = await source.check(p)
    p.checkedAt = time
    if (result.version && p.versions[0]?.sha !== result.version.sha) p.versions.unshift(result.version)
    if (result.pr) p.pr = result.pr
    if (p.status !== result.status) p.updatedAt = new Date(time).toISOString()
    p.status = result.status
    p.retrySave = result.retrySave
    p.error = result.error
    await store.save(p)
  }

  async function route(req: Request) {
    const { pathname } = new URL(req.url)
    const get = req.method === 'GET'
    const post = req.method === 'POST'
    if (!get && !post) throw new ApiError(405, 'この操作は利用できません。')
    if (get && pathname === '/api/config') return json(source.config)
    if (get && pathname === '/api/catalog') return json(await source.list())
    if (get && pathname === '/api/previews' && source.config.mode === 'live' && source.previews) {
      const page = new URL(req.url).searchParams.get('page') ?? '1'
      if (!/^[1-9]\d{0,3}$/.test(page)) throw new ApiError(400, 'ページ番号が無効です。')
      return json(await source.previews(Number(page)))
    }
    const preview = /^\/api\/preview\/([a-f0-9]{24})\/([a-f0-9]{40})$/.exec(pathname)
    if (get && preview) return json(await source.preview(preview[1], preview[2]))
    const file = /^\/api\/files\/([a-z0-9-]{3,48})\/([a-f0-9]{40})\/(game\.js|cover\.webp)$/.exec(pathname)
    if (get && file && source.file)
      return source.file(file[1], file[2], file[3] as 'game.js' | 'cover.webp')
    const ownerHash = await actor(req)
    if (post && !ownerHash) throw new ApiError(401, 'このブラウザの制作情報がありません。')
    if (post && source.config.mode === 'read-only')
      throw new ApiError(503, '現在は公開ゲームのプレイのみ利用できます。')
    if (post && pathname === '/api/projects') {
      const { id, author, idea } = submissionSchema.parse(await readInput(req))
      return serial(id, async () => {
        const existing = await store.load(id)
        if (existing) {
          if (existing.ownerHash !== ownerHash) throw new ApiError(409, '別の作品IDでお試しください。')
          return json(publicData(existing, true))
        }
        const createdAt = new Date().toISOString()
        const p: RecordData = {
          id,
          author,
          ownerHash: ownerHash!,
          createdAt,
          updatedAt: createdAt,
          versions: [],
          status: 'queued',
          request: requestSchema.parse({
            id,
            task: randomId(),
            idea,
            author,
            base: null,
            createdAt,
            engine: source.config.engine,
          }),
        }
        await dispatch(p)
        return json(publicData(p, true), 202)
      })
    }
    const match = /^\/api\/projects\/([a-f0-9]{24})(?:\/(revise|review|retry-save))?$/.exec(pathname)
    if (!match || (get && match[2]) || (post && !match[2]))
      throw new ApiError(404, 'ページが見つかりません。')
    const [, id, operation] = match
    const body = post ? await readInput(req) : undefined
    return serial(id, async () => {
      const p = await store.load(id)
      if (!p) throw new ApiError(404, '作品が見つかりません。')
      const owner = p.ownerHash === ownerHash
      if (post && !owner) throw new ApiError(403, 'この作品を変更できるのは、作成したブラウザだけです。')
      // retrySave validates the current run and exact failed job itself. Keep
      // duplicate clicks serialized against the saved state during GitHub's lag.
      if (operation !== 'retry-save') await refresh(p, post)
      if (get) return json(publicData(p, owner))
      if (operation === 'retry-save') {
        const { run } = z.strictObject({ run: z.string().regex(/^\d+$/) }).parse(body)
        if (
          source.config.mode !== 'live' ||
          !source.retrySave ||
          p.status !== 'failed' ||
          !p.retrySave ||
          p.run !== run
        )
          throw new ApiError(409, '保存状況が変わりました。制作状況を再確認してください。')
        await source.retrySave(p)
        p.status = 'saving'
        p.error = undefined
        p.retrySave = undefined
        p.checkedAt = Date.now()
        p.updatedAt = new Date(p.checkedAt).toISOString()
        await store.save(p)
        return json(publicData(p, true), 202)
      }
      if (operation === 'revise') {
        const { base, idea } = revisionSchema.parse(body)
        if (
          p.retrySave ||
          !['review', 'failed'].includes(p.status) ||
          base !== (p.versions[0]?.sha ?? null)
        )
          throw new ApiError(409, '更新があります。最新版を開いてからお試しください。')
        if (p.versions.length >= 30) throw new ApiError(409, '1つの作品で試せる版の上限に達しました。')
        p.request = { ...p.request, task: randomId(), idea, base, engine: source.config.engine }
        await dispatch(p)
        return json(publicData(p, true), 202)
      }
      if (source.config.mode !== 'local' || !source.decide)
        throw new ApiError(403, '承認操作はGitHubで行ってください。')
      const { sha, action } = decisionSchema.parse(body)
      if (p.status !== 'review' || p.versions[0]?.sha !== sha)
        throw new ApiError(409, '最新の試遊版を確認してください。')
      await source.decide(id, sha, action)
      p.status = action === 'approve' ? 'published' : 'closed'
      p.updatedAt = new Date().toISOString()
      await store.save(p)
      return json(publicData(p, true))
    })
  }
  return async (req: Request): Promise<Response> => {
    try {
      return await route(req)
    } catch (error) {
      if (error instanceof ApiError) return json({ error: error.message }, error.status)
      if (error instanceof z.ZodError) return json({ error: '入力内容や文字数を確認してください。' }, 400)
      return json({ error: 'データを取得できませんでした。少し待ってからお試しください。' }, 502)
    }
  }
}
