import { test, expect } from '@playwright/test'
import { previewPath, type Preview } from '../../shared/model'

test('a guest can pin a commit, revisit after a revision, play, and remove just the bookmark', async ({
  page,
}) => {
  const id = '9'.repeat(24)
  const old = 'a'.repeat(40),
    next = 'b'.repeat(40)
  let head = old
  const guest = (revision: string): Preview => ({
    id,
    revision,
    title: revision === old ? '夜の浜辺' : '朝の浜辺',
    genre: 'action',
    author: { name: 'みどり', avatar: 2 },
    description: '浜辺を走ろう',
    controls: 'タップ',
    createdAt: '2026-12-10T00:00:00.000Z',
    latest: head,
    pr: 18,
    source: '/test-game.js',
    cover: '/seed.svg',
  })
  let code = 0,
    writes = 0,
    catalog = 0
  await page.route('**/test-game.js', async (r) => {
    code++
    await r.fulfill({
      contentType: 'text/javascript',
      body: 'function createGame(api){return function tick(){api.ctx.fillRect(10,10,100,100); if(api.input.tap){api.score(720);api.end(true)}}}',
    })
  })
  await page.route('**/api/**', async (r) => {
    const path = new URL(r.request().url()).pathname
    if (r.request().method() !== 'GET') writes++
    if (path === '/api/config') return r.fulfill({ json: { mode: 'live', engine: 'ai' } })
    if (path === '/api/catalog') {
      catalog++
      return r.fulfill({ json: [] })
    }
    if (path === '/api/previews')
      return r.fulfill({ json: { games: [guest(head)], more: false, skipped: 0 } })
    if (path.startsWith('/api/preview/')) return r.fulfill({ json: guest(path.split('/').at(-1)!) })
    return r.fulfill({ status: 404, json: { error: 'No local project' } })
  })
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  await page.setViewportSize({ width: 320, height: 760 })
  await page.goto('/previews')
  const play = page.getByRole('link', { name: '夜の浜辺を試遊する' })
  await expect(play).toHaveAttribute('href', previewPath(id, old))
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await btn('この版を保存').click()
  head = next
  await btn('更新').click()
  await expect(page.getByRole('link', { name: '朝の浜辺を試遊する' })).toHaveAttribute(
    'href',
    previewPath(id, next),
  )
  await btn('保存した版').click()
  await page.reload()
  await expect(page.getByText('新版あり')).toBeVisible()
  await play.click()
  await expect(page.getByRole('heading', { name: '夜の浜辺' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'PR #18' })).toBeVisible()
  await expect(btn('修正して試遊')).toHaveCount(0)
  await expect(btn('承認して公開')).toHaveCount(0)
  expect(code).toBe(0)
  await btn('プレイする').click()
  await expect(btn('一時停止')).toBeEnabled()
  await page.frameLocator('iframe').locator('canvas').click()
  await expect(page.locator('.best')).toHaveText('720')
  expect(code).toBe(1)
  await btn('試遊室に戻る').click()
  await play.click()
  await expect(page.locator('.best')).toHaveText('720')
  await btn('最新版を開く').click()
  await expect(page.getByRole('heading', { name: '朝の浜辺' })).toBeVisible()
  await expect(page.locator('.best')).toHaveText('0')
  await btn('試遊室').click()
  await btn('保存した版').click()
  await btn('保存から外す').click()
  await expect(page.getByText('保存した試遊版はありません')).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('picotane:played'))).toBeNull()
  expect(catalog).toBe(0)
  expect(writes).toBe(0)
})
test('a saved local preview can be removed even if the original repository is unavailable', async ({
  page,
}) => {
  const id = 'f'.repeat(24),
    sha = '7'.repeat(40)
  const requests: string[] = []
  await page.route('**/api/previews*', async (route) => {
    requests.push(route.request().url())
    await route.abort()
  })
  await page.goto('/')
  await page.evaluate(
    (pin) => localStorage.setItem('picotane:pins-local', JSON.stringify([null, pin, { id: 'wrong' }])),
    { id, sha },
  )
  await page.getByRole('button', { name: '試遊室', exact: true }).click()
  await expect(page.getByText('この版を読み込めませんでした')).toBeVisible()
  await page.getByRole('button', { name: '保存から外す' }).click()
  await expect(page.getByText('保存した試遊版はありません')).toBeVisible()
  expect(requests).toHaveLength(0)
})
