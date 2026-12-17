import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, writeFile, unlink } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { join, resolve } from 'node:path'
import { branchFor, gameIdPattern, gamesRepo, randomId, shaPattern } from '../shared/model.ts'
import type { GameMeta, Listing } from '../shared/model.ts'
import { metaSchema, serializeMeta, validateCode } from '../shared/validation.ts'
import { develop } from '../scripts/develop.ts'
import { launchPlayer, playtest } from '../scripts/playtest.ts'
import type { BuildRequest, Draft, Progress, RecordData, Source, Store } from './contract.ts'
import { ApiError } from './contract.ts'

// Antivirus and synced folders on Windows can briefly hold a handle during atomic replacement.
export async function retryFileOperation<T>(operation: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await operation()
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (attempt >= 7 || !code || !['EBUSY', 'EPERM', 'EACCES'].includes(code)) throw error
      await wait(12 * 2 ** attempt)
    }
  }
}

async function loadJson<T>(path: string): Promise<T | undefined> {
  try {
    return JSON.parse(await retryFileOperation(() => readFile(path, 'utf8'))) as T
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw e
  }
}

async function saveJson(path: string, value: unknown) {
  const tmp = path + '.' + randomId() + '.tmp'
  await writeFile(tmp, JSON.stringify(value), { mode: 0o600 })
  try {
    await retryFileOperation(() => rename(tmp, path))
  } catch (error) {
    await unlink(tmp).catch(() => {})
    throw error
  }
}

export async function localStore(folder: string): Promise<Store> {
  await mkdir(folder, { recursive: true })
  const path = (id: string) => join(folder, id + '.json')
  return { load: (id) => loadJson<RecordData>(path(id)), save: (p) => saveJson(path(p.id), p) }
}

// Only an isolated bare repository is ever mutated. No user worktree, hooks, remotes or shell interpolation.
export async function localLibrary(folder: string, engine: BuildRequest['engine']): Promise<Source> {
  await mkdir(folder, { recursive: true })
  const repo = resolve(folder, 'library.git')
  const base = resolve('PicoTane-Games')
  const git = (args: string[], input?: string | Buffer) =>
    new Promise<Buffer>((ok, fail) => {
      const child = execFile(
        'git',
        ['-c', 'core.hooksPath=disabled-hooks', ...args],
        {
          cwd: folder,
          windowsHide: true,
          encoding: 'buffer',
          maxBuffer: 4 * 1024 * 1024,
          timeout: 60000,
          env: {
            ...process.env,
            GIT_TERMINAL_PROMPT: '0',
            GIT_AUTHOR_NAME: 'PicoTane Local',
            GIT_COMMITTER_NAME: 'PicoTane Local',
            GIT_AUTHOR_EMAIL: 'local@picotane.invalid',
            GIT_COMMITTER_EMAIL: 'local@picotane.invalid',
          },
        },
        (error, stdout) => (error ? fail(error) : ok(stdout)),
      )
      child.stdin?.on('error', () => {})
      child.stdin?.end(input)
    })
  const raw = (args: string[], input?: string | Buffer) => git(['--git-dir=' + repo, ...args], input)
  const text = async (args: string[], input?: string | Buffer) =>
    (await raw(args, input)).toString('utf8').trim()
  const ref = (name: string) => text(['rev-parse', '--verify', 'refs/heads/' + name])
  if (!existsSync(join(repo, 'HEAD'))) await git(['init', '--bare', '--initial-branch=main', repo])
  if ((await text(['rev-parse', '--is-bare-repository'])) !== 'true')
    throw new Error('An isolated bare repository is required')
  if (!(await text(['for-each-ref', '--format=%(refname)', 'refs/heads/main']))) {
    const url = existsSync(join(base, '.git')) ? base : 'https://github.com/' + gamesRepo + '.git'
    // actions/checkout and local --depth clones may contain only the tip. Git can
    // otherwise exit successfully while rejecting the ref and leaving main unborn.
    await raw(['fetch', '--no-tags', '--update-shallow', url, 'refs/heads/main:refs/heads/main'])
    await ref('main')
  }
  const contents = (id: string, sha: string, file: string) => {
    if (!shaPattern.test(sha) || !gameIdPattern.test(id)) throw new Error('Invalid game identifier')
    return raw(['cat-file', 'blob', sha + ':games/' + id + '/' + file])
  }
  async function readMeta(id: string, sha: string): Promise<GameMeta> {
    return metaSchema.parse(JSON.parse((await contents(id, sha, 'game.json')).toString('utf8')))
  }
  async function readGame(id: string, revision: string | null) {
    const sha = revision ?? (await ref('main'))
    const [meta, program] = await Promise.all([readMeta(id, sha), contents(id, sha, 'game.js')])
    return { meta, code: validateCode(program.toString('utf8')) }
  }
  const listing = async (id: string, sha: string): Promise<Listing> => {
    const url = '/api/files/' + id + '/' + sha + '/'
    return {
      ...(await readMeta(id, sha)),
      id,
      revision: sha,
      source: url + 'game.js',
      cover: url + 'cover.webp',
    }
  }
  async function belongs(id: string, sha: string) {
    if (!gameIdPattern.test(id) || !shaPattern.test(sha)) return false
    try {
      const commits = await text([
        'log',
        '--format=%H',
        'refs/heads/' + branchFor(id),
        '--',
        'games/' + id + '/',
      ])
      return commits.split(/\s+/).includes(sha)
    } catch {
      return false
    }
  }

  async function saveGame(task: BuildRequest, draft: Draft, cover: Buffer) {
    const branch = 'refs/heads/' + branchFor(task.id)
    const parent = task.base ?? (await ref('main'))
    const existing = await text(['for-each-ref', '--format=%(objectname)', branch])
    if (existing !== (task.base ?? '')) throw new ApiError(409, '開発ブランチが更新されました。')
    const blob = (b: string | Buffer) => text(['hash-object', '-w', '--stdin'], b)
    const [meta, code, image] = await Promise.all([
      blob(serializeMeta(draft.meta)),
      blob(draft.code),
      blob(cover),
    ])
    const tree = (entries: string[]) => text(['mktree'], entries.join('\n') + '\n')
    const game = await tree([
      '100644 blob ' + code + '\tgame.js',
      '100644 blob ' + meta + '\tgame.json',
      '100644 blob ' + image + '\tcover.webp',
    ])
    async function replaceTree(at: string, name: string, hash: string) {
      const entries = (await text(['ls-tree', at])).split('\n').filter((v) => v && !v.endsWith('\t' + name))
      return tree([...entries, '040000 tree ' + hash + '\t' + name])
    }
    const games = await replaceTree(parent + ':games', task.id, game)
    const root = await replaceTree(parent, 'games', games)
    const sha = await text([
      'commit-tree',
      root,
      '-p',
      parent,
      '-m',
      'Build ' + task.id + ' (' + task.task + ')',
    ])
    await text(['update-ref', branch, sha, task.base ?? '0'.repeat(40)])
    return sha
  }

  const stateFile = (task: string) => join(folder, 'run-' + task + '.json')
  const activeJobs = new Map<string, Progress>()
  async function build(task: BuildRequest) {
    async function change(value: Progress) {
      activeJobs.set(task.task, value)
      if (value.status === 'review' || value.status === 'failed') {
        await saveJson(stateFile(task.task), value)
        activeJobs.delete(task.task)
      }
    }
    try {
      await change({ status: 'coding' })
      const draft = await develop(task, readGame)
      await change({ status: 'testing' })
      const browser = await launchPlayer()
      let cover: Buffer
      try {
        cover = await playtest(browser, draft.code, draft.meta.audio)
      } finally {
        await browser.close()
      }
      await change({ status: 'saving' })
      const sha = await saveGame(task, draft, cover)
      await change({
        status: 'review',
        version: { sha, meta: draft.meta, savedAt: new Date().toISOString() },
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : ''
      if (process.env.CI && engine === 'template') {
        // Never print prompts, generated code, access keys or raw command output.
        const stage = activeJobs.get(task.task)?.status
        const known = [
          'Game did not start in isolated player',
          'Game failed during input',
          'The game requested a missing or invalid sound effect',
          'Empty canvas after input',
          'No visible response to input',
          'Cover exceeds size limit',
          'Invalid audio plan',
          'Discontinuous audio loop',
          'Silent, overloaded or overlong audio',
          'Game metadata exceeds 4 KiB',
        ]
        const reason = known.includes(message)
          ? message
          : error instanceof Error
            ? error.name
            : 'Unknown error'
        console.warn('Offline playtest failed at ' + stage + ' (' + reason + ')')
      }
      const failed = message.includes('OPENAI_API_KEY')
        ? 'OPENAI_API_KEY が未設定です。'
        : message.includes('Generation service')
          ? 'AIサービスに接続できませんでした。設定を確認してください。'
          : message.includes('browserType.launch')
            ? 'Chromeの起動に失敗しました。Playwright用のChromiumを用意してください。'
            : 'ゲームの作成または動作確認に失敗しました。内容を変えて再試行してください。'
      await change({ status: 'failed', error: failed })
    }
  }

  let cached: { sha: string; entries: Listing[]; covers: Map<string, Buffer> } | undefined
  // One process per batch keeps Windows startup fast without unpacking game code to disk.
  async function batch(sha: string, files: string[]) {
    const data = await raw(
      ['cat-file', '--batch'],
      files.map((file) => sha + ':games/' + file + '\n').join(''),
    )
    let offset = 0
    return files.map(() => {
      const line = data.indexOf(10, offset)
      const match = /^[a-f0-9]{40} blob (\d+)$/.exec(data.toString('ascii', offset, line).trim())
      if (!match) throw new Error('Incomplete local game')
      const start = line + 1
      offset = start + Number(match[1]) + 1
      return data.subarray(start, offset - 1)
    })
  }
  let queue = Promise.resolve()
  return {
    config: { mode: 'local', engine },
    async list() {
      const sha = await ref('main')
      if (cached?.sha === sha) return cached.entries
      const ids = (await text(['ls-tree', '--name-only', sha + ':games']))
        .split('\n')
        .filter((id) => gameIdPattern.test(id))
      const entries: Listing[] = []
      for (let i = 0; i < ids.length; i += 100) {
        const group = ids.slice(i, i + 100)
        const blobs = await batch(
          sha,
          group.map((id) => id + '/game.json'),
        )
        group.forEach((id, j) => {
          const url = '/api/files/' + id + '/' + sha + '/'
          const meta = metaSchema.parse(JSON.parse(blobs[j].toString('utf8')))
          entries.push({ ...meta, id, revision: sha, source: url + 'game.js', cover: url + 'cover.webp' })
        })
      }
      entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      const first = entries.slice(0, 12)
      const images = first.length
        ? await batch(
            sha,
            first.map((item) => item.id + '/cover.webp'),
          )
        : []
      const covers = new Map(first.map((entry, i) => [entry.id, images[i]]))
      cached = { sha, entries, covers }
      return entries
    },
    async preview(id, sha) {
      if (!(await belongs(id, sha))) throw new ApiError(404, '指定した試遊版が見つかりません。')
      return listing(id, sha)
    },
    async file(id, sha, filename) {
      if (!gameIdPattern.test(id)) throw new ApiError(404, '作品が見つかりません。')
      try {
        const preloaded =
          filename === 'cover.webp' && cached?.sha === sha ? cached.covers.get(id) : undefined
        const data = preloaded ?? (await contents(id, sha, filename))
        return new Response(new Uint8Array(data), {
          headers: {
            'Content-Type': filename === 'game.js' ? 'text/plain; charset=utf-8' : 'image/webp',
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': 'private,max-age=31536000,immutable',
          },
        })
      } catch {
        throw new ApiError(404, 'ファイルが見つかりません。')
      }
    },
    async submit(task) {
      activeJobs.set(task.task, { status: 'queued' })
      queue = queue
        .then(() => build(task))
        .catch(() => {
          activeJobs.set(task.task, {
            status: 'failed',
            error: '制作履歴を保存できませんでした。保存先を確認してください。',
          })
        })
      return task.task
    },
    async check(project) {
      if (project.status === 'review' && project.versions.length) {
        try {
          await text(['merge-base', '--is-ancestor', project.versions[0].sha, 'refs/heads/main'])
          return { status: 'published' }
        } catch {
          return { status: 'review' }
        }
      }
      const run = project.request.task
      const latest = activeJobs.get(run) ?? (await loadJson<Progress>(stateFile(run)))
      if (latest) return latest
      // Recover the commit even if the process stopped between update-ref and saving the result.
      const tip = await text([
        'for-each-ref',
        '--format=%(objectname)',
        'refs/heads/' + branchFor(project.id),
      ])
      if (tip && (await text(['log', '-1', '--format=%s', tip])).endsWith('(' + run + ')')) {
        return {
          status: 'review',
          version: { sha: tip, meta: await readMeta(project.id, tip), savedAt: new Date().toISOString() },
        }
      }
      return { status: 'failed', error: '制作が中断されました。もう一度お試しください。' }
    },
    async decide(id, sha, action) {
      if ((await ref(branchFor(id))) !== sha) throw new ApiError(409, '対象の版が更新されています。')
      if (action === 'close') return
      const main = await ref('main')
      const tree = await text(['merge-tree', '--write-tree', main, sha])
      if (!shaPattern.test(tree)) throw new ApiError(409, 'ローカルの統合に失敗しました。')
      const merged = await text([
        'commit-tree',
        tree,
        '-p',
        main,
        '-p',
        sha,
        '-m',
        'Approve ' + id + ' at ' + sha,
      ])
      await text(['update-ref', 'refs/heads/main', merged, main])
    },
  }
}
