import { test, expect } from '@playwright/test'
import { createApi } from '../../server/api'
import { requestSchema, type BuildRequest, type Draft, type RecordData } from '../../server/contract'
import { githubLibrary, type GitRequest } from '../../server/github'
import { develop } from '../../scripts/develop'
import { publishBranch, type PullResponse, type WriteApi } from '../../scripts/pull-request'
import { branchFor, gamesRepo, gamesRepoId, type Listing } from '../../shared/model'

// The real UI, API, generator and PR writer run here. Only GitHub and the CDN are in memory.
// No token, external request or real pull request is required.
test('public submission, PR revisions, pinned previews and a reviewed merge', async ({ page, request }) => {
  const catalog: Listing[] = await (await request.get('/api/catalog')).json()
  const game = catalog.find((item) => item.id === 'jelly-pop')!
  const { id: template, cover, source, revision: initial, ...meta } = game
  const image = await (await request.get(cover)).body()
  const original = { meta, code: await (await request.get(source)).text() }
  const versions = new Map<string, { task: BuildRequest; draft: Draft }>()
  const repository = { id: Number(gamesRepoId) }
  const merged = 'e'.repeat(40)
  let main = initial
  let current: PullResponse | undefined
  let saved: RecordData | undefined
  let job: BuildRequest
  let submissions = 0
  let savedAgain = 0
  const writes: string[] = []

  async function dispatch(task: BuildRequest) {
    const path = branchFor(task.id)
    const sha = String(++submissions).repeat(40)
    const draft = await develop(task, async (id, ref) => {
      if (ref) return versions.get(ref)!.draft
      expect(id).toBe(template)
      return original
    })
    const git = async (endpoint: string, method = 'GET', body?: unknown) => {
      if (endpoint.startsWith('pulls?')) return current ? [current] : []
      if (endpoint.startsWith('git/matching-refs/heads/'))
        return current ? [{ ref: 'refs/heads/' + path, object: { sha: current.head.sha } }] : []
      if (endpoint === 'git/ref/heads/main') return { object: { sha: main } }
      if (endpoint.startsWith('git/commits/')) return { tree: { sha: initial }, message: 'Previous commit' }
      writes.push(method + ' ' + endpoint)
      if (endpoint === 'git/trees') {
        expect(body).toMatchObject({
          tree: [
            { path: path + '/game.js', content: draft.code },
            { path: path + '/game.json', content: JSON.stringify(draft.meta, null, 2) + '\n' },
            { path: path + '/cover.webp' },
          ],
        })
      } else if (endpoint === 'git/commits') {
        expect(body).toMatchObject({
          parents: [task.base ?? main],
          message: expect.stringContaining('[task ' + task.task + ']'),
        })
      } else if (endpoint === 'git/refs') {
        expect(body).toEqual({ sha, ref: 'refs/heads/' + path })
      } else if (endpoint === 'git/refs/heads/' + path) {
        expect(body).toEqual({ sha, force: false })
      } else if (endpoint === 'pulls' || endpoint === 'pulls/42') {
        expect(body).toMatchObject({ body: expect.stringContaining('/preview/' + task.id + '/' + sha) })
        current = {
          head: { repo: repository, ref: path, sha },
          base: { repo: repository, ref: 'main' },
          number: 42,
          node_id: 'test-pr',
          state: 'open',
          body: (body as { body: string }).body,
        }
        return current
      } else if (endpoint !== 'git/blobs') throw new Error('Unexpected GitHub write ' + endpoint)
      return { sha }
    }
    await publishBranch(git as WriteApi, task, draft, image, '')
    versions.set(sha, { task, draft })
    job = task
    return { workflow_run_id: submissions }
  }

  const github = async (path: string, body?: unknown) => {
    if (path === 'actions/workflows/generate.yml/dispatches') {
      const input = body as { ref: string; inputs: { request: string; task: string } }
      const task = requestSchema.parse(JSON.parse(input.inputs.request))
      expect(input).toEqual({ ref: 'main', inputs: { task: task.task, request: JSON.stringify(task) } })
      expect(task.base).toBe(current?.head.sha ?? null)
      return dispatch(task)
    }
    // Simulate the observed failure after updating the PR. Reuse its
    // uploaded artifact and commit when only the submit job is retried.
    if (path === 'actions/runs/2/jobs')
      return {
        jobs: [
          { id: 31, run_id: 2, name: 'develop', conclusion: 'success' },
          { id: 32, run_id: 2, name: 'submit', conclusion: 'failure' },
        ],
      }
    if (path === 'actions/runs/2/artifacts') return { artifacts: [{ name: 'game', expired: false }] }
    if (path === 'actions/jobs/32/rerun') {
      expect(body).toEqual({})
      savedAgain++
      return {}
    }
    if (path === 'actions/runs/' + submissions)
      return {
        id: submissions,
        event: 'workflow_dispatch',
        display_title: 'PicoTane / ' + job.task,
        head_branch: 'main',
        path: '.github/workflows/generate.yml',
        status: 'completed',
        conclusion: submissions === 2 && !savedAgain ? 'failure' : 'success',
      }
    if (path === 'git/ref/heads/main') return { object: { sha: main } }
    if (path === 'git/trees/' + main + '?recursive=1')
      return {
        truncated: false,
        tree: main === initial ? [] : [{ type: 'blob', path: current!.head.ref + '/game.json', sha: main }],
      }
    if (path.startsWith('pulls?')) return current ? [current] : []
    if (path === 'pulls/42') return current
    if (path === 'pulls/42/commits?per_page=100') return [...versions.keys()].map((sha) => ({ sha }))
    if (path.startsWith('git/commits/')) {
      const { task } = versions.get(path.split('/').at(-1)!)!
      return {
        parents: [{ sha: task.base ?? main }],
        committer: { date: task.createdAt },
        message: 'Game [task ' + task.task + ']',
      }
    }
    if (path.startsWith('contents/' + current?.head.ref + '/game.json?ref=')) {
      const ref = path.split('=').at(-1)!
      const version = versions.get(ref === merged ? current!.head.sha : ref)!
      return {
        encoding: 'base64',
        content: Buffer.from(JSON.stringify(version.draft.meta)).toString('base64'),
      }
    }
    throw new Error('Unexpected GitHub read ' + path)
  }
  const library = githubLibrary(github as GitRequest, { mode: 'live', engine: 'template' })
  const handle = createApi(library, {
    async load() {
      return structuredClone(saved)
    },
    async save(project) {
      saved = structuredClone(project)
    },
  })
  await page.route('**/api/**', async (route) => {
    const r = route.request()
    const result = await handle(
      new Request(r.url(), { method: r.method(), headers: await r.allHeaders(), body: r.postData() }),
    )
    await route.fulfill({
      status: result.status,
      headers: Object.fromEntries(result.headers),
      body: await result.text(),
    })
  })
  await page.route('https://raw.githubusercontent.com/**', async (route) => {
    const url = new URL(route.request().url())
    const sha = url.pathname.split('/')[3]
    const version = versions.get(sha === merged ? current!.head.sha : sha)!
    expect(url.pathname).toContain('/' + gamesRepo + '/' + sha + '/' + current!.head.ref + '/')
    const js = url.pathname.endsWith('/game.js')
    await route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      contentType: js ? 'text/plain' : 'image/webp',
      body: js ? version.draft.code : image,
    })
  })

  await page.goto('/')
  await expect(page.getByText(/GitHub連携版/)).toBeVisible()
  await page.getByLabel('ゲームのアイデア').fill('「青空ゼリー」パズルゲームにBGMと効果音をつけて')
  const create = page.getByRole('button', { name: 'ゲームをつくる', exact: true })
  await create.click()
  await expect(page.getByRole('dialog')).toContainText('公開リポジトリ')
  await page.keyboard.press('Escape')
  expect(submissions).toBe(0)
  await create.click()
  await page.getByRole('button', { name: '制作を開始' }).click()
  await page.waitForURL('**/preview/**')
  const first = page.url()
  expect(current!.body).toContain('BGM 108 BPM、効果音8種類')
  await expect(page.getByRole('link', { name: 'PR #42' })).toHaveAttribute(
    'href',
    'https://github.com/' + gamesRepo + '/pull/42',
  )
  await expect(page.getByRole('button', { name: '承認して公開' })).toHaveCount(0)
  await page.getByRole('button', { name: 'プレイする' }).click()
  await expect(page.getByRole('button', { name: '一時停止', exact: true })).toBeEnabled()
  await page.getByLabel('変更したいところはありますか？').fill('「夕焼けゼリー」もっと速く。BGMは消して')
  await page.getByRole('button', { name: '修正して試遊' }).click()
  await page.getByRole('button', { name: '修正を開始' }).click()
  await expect(page.getByRole('heading', { name: 'GitHubへの保存に失敗しました' })).toBeVisible()
  await expect(page.getByRole('button', { name: '再試行する', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '前の試遊版を開く' })).toBeVisible()
  await page.getByRole('button', { name: '保存だけを再試行' }).click()
  await expect(page.getByRole('heading', { name: '夕焼けゼリー' })).toBeVisible()
  expect(submissions).toBe(2)
  expect(savedAgain).toBe(1)
  const [firstPlan, secondPlan] = [...versions.values()].map(({ draft }) => draft.meta.audio)
  expect(firstPlan?.bgm?.style).toBe('aquatic')
  expect(secondPlan?.bgm).toBeNull()
  expect(current!.body).toContain('BGMなし、効果音8種類')
  expect(current!.body).not.toContain('BGM 108 BPM')
  expect(secondPlan?.sfx).toEqual(firstPlan?.sfx)
  await expect(page.getByRole('link', { name: 'PR #42' })).toBeVisible()
  const latest = page.url()
  expect(latest).not.toBe(first)
  expect(writes.filter((s) => s.includes('pulls'))).toEqual(['POST pulls', 'PATCH pulls/42'])
  expect(writes.filter((s) => s.includes('git/refs'))).toEqual([
    'POST git/refs',
    'PATCH git/refs/heads/' + current!.head.ref,
  ])
  expect(await library.list()).toHaveLength(0)
  await page.goto(first)
  await expect(page.getByRole('heading', { name: '青空ゼリー' })).toBeVisible()
  await page.getByRole('button', { name: '音量調整' }).click()
  await expect(page.getByRole('button', { name: 'BGMを試聴' })).toBeVisible()
  await expect(page.getByRole('button', { name: '修正して試遊' })).toHaveCount(0)
  main = merged
  Object.assign(current!, { state: 'closed', merged_at: new Date(Date.now() + 1000).toISOString() })
  saved!.checkedAt = 0
  await page.goto(latest)
  await page.getByRole('button', { name: '公開版で遊ぶ' }).click()
  await expect(page).toHaveURL(new RegExp('/play/' + job!.id + '$'))
  await expect(page.getByRole('heading', { name: '夕焼けゼリー' })).toBeVisible()
  await page.getByRole('button', { name: '音量調整' }).click()
  await expect(page.getByRole('button', { name: 'BGMを試聴' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '取得の効果音を試聴' })).toBeVisible()
  expect((await library.list()).map((g) => g.revision)).toEqual([merged])
})
