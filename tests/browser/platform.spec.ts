import { test, expect, type Page } from '@playwright/test'
import type { Listing } from '../../shared/model'
import { waitForLocalPreview } from './preview'

async function catalog(page: Page) {
  return (await (await page.request.get('/api/catalog')).json()) as Listing[]
}
test('search, genre filter, favorites and edit the browser profile', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('article')).toHaveCount((await catalog(page)).length)
  await page.getByRole('button', { name: 'パズル', exact: true }).click()
  await expect(page.getByText('ゼリーポップ', { exact: true })).toBeVisible()
  await expect(page.getByText('NEON DRIVE', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'すべて' }).click()
  await page.keyboard.press('/')
  const search = page.getByRole('textbox', { name: 'ゲームを検索' })
  await expect(search).toBeFocused()
  await search.fill('Neon')
  await expect(page.locator('article')).toHaveCount(1)
  await page.getByRole('button', { name: 'お気に入りに追加' }).click()
  await page.getByRole('button', { name: 'お気に入り', exact: true }).click()
  await page.reload()
  await expect(page.getByText('NEON DRIVE', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'お気に入りから外す' }).click()
  await expect(page.getByText('お気に入りはまだありません')).toBeVisible()
  await page.getByRole('button', { name: 'プロフィール' }).click()
  await page.getByText('プロフィールを編集').click()
  await page.getByLabel('プレイヤー名').fill('ピコ')
  await page.getByRole('button', { name: 'アイコン 3' }).click()
  await page.getByRole('button', { name: '保存する' }).click()
  await page.reload()
  await page.getByRole('button', { name: 'プロフィール' }).click()
  await expect(page.getByText('ピコ', { exact: true })).toBeVisible()
})

test('start, move, pause, restart and mute a published game', async ({ page }) => {
  await page.goto('/play/jelly-pop')
  await page.getByRole('button', { name: 'プレイする' }).click()
  const pause = page.getByRole('button', { name: '一時停止', exact: true })
  await expect(pause).toBeEnabled()
  const game = page.frameLocator('iframe').locator('canvas')
  await expect(game).toBeVisible()
  const rect = await game.boundingBox()
  await game.click({ position: { x: (rect!.width * 367) / 960, y: (rect!.height * 255) / 540 } })
  await expect(page.locator('.score b')).not.toHaveText('0')
  await page.keyboard.press('p')
  await expect(page.getByText('一時停止', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '再開する' }).click()
  await page.getByRole('button', { name: 'ミュート' }).click()
  await expect(page.getByRole('button', { name: '音を出す' })).toBeVisible()
  await page.getByRole('button', { name: 'リスタート' }).click()
  await expect(pause).toBeEnabled()
  await expect(page.locator('.score b')).toHaveText('0')
  await page.getByRole('button', { name: '全画面', exact: true }).click()
  await expect(page.getByRole('button', { name: '全画面を解除' })).toBeVisible()
  await page.getByRole('button', { name: '全画面を解除' }).click()
})

test('unapproved revisions stay off main, playtest links remain immutable and another device cannot edit', async ({
  browser,
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'ゲームをつくる', exact: true }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await page.getByRole('button', { name: 'おまかせ' }).click()
  const prompt = page.getByLabel('ゲームのアイデア')
  await expect(prompt).not.toHaveValue('')
  await prompt.fill('「きらきら飛行」宇宙で星を集める')
  await page.getByRole('button', { name: 'ゲームをつくる', exact: true }).click()
  await page.waitForURL('**/projects/*')
  const id = page.url().split('/').at(-1)!
  await page.reload()
  await waitForLocalPreview(page)
  const url = page.url()
  const sha = url.split('/').at(-1)!
  expect(sha).toMatch(/^[a-f0-9]{40}$/)
  await expect(page.getByRole('heading', { name: 'きらきら飛行' })).toBeVisible()
  expect((await catalog(page)).find((g) => g.id === id)).toBeUndefined()
  const guest = await browser.newPage()
  await guest.goto(url)
  await guest.getByRole('button', { name: 'プレイする' }).click()
  await expect(guest.getByRole('button', { name: '一時停止', exact: true })).toBeEnabled()
  await expect(guest.getByRole('button', { name: '承認して公開' })).toHaveCount(0)
  const key = 'Bearer ' + '1'.repeat(64)
  const origin = new URL(url).origin
  const forbidden = await guest.request.post(origin + '/api/projects/' + id + '/revise', {
    headers: { Authorization: key, Origin: origin },
    data: { base: sha, idea: '編集' },
  })
  expect(forbidden.status()).toBe(403)
  await guest.close()
  await page.getByLabel('変更したいところはありますか？').fill('「きらきら飛行２」もっと速く')
  await page.getByRole('button', { name: '修正して試遊' }).click()
  await page.getByRole('button', { name: '修正を開始' }).click()
  await page.waitForURL('**/projects/*')
  await waitForLocalPreview(page)
  const latest = page.url()
  expect(latest).not.toBe(url)
  await expect(page.getByRole('heading', { name: 'きらきら飛行２' })).toBeVisible()
  expect((await catalog(page)).find((g) => g.id === id)).toBeUndefined()
  await page.getByLabel('試遊するバージョン').selectOption(sha)
  await expect(page.getByRole('heading', { name: 'きらきら飛行', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '承認して公開' })).toHaveCount(0)
  await page.getByRole('button', { name: '最新版を開く' }).click()
  await expect(page).toHaveURL(latest)
  await page.getByRole('button', { name: '承認して公開' }).click()
  await page.getByRole('button', { name: 'ローカルで公開する' }).click()
  await page.getByRole('button', { name: '公開版で遊ぶ' }).click()
  await page.waitForURL('**/play/' + id)
  await expect(page.getByText('きらきら飛行２', { exact: true })).toBeVisible()
  expect((await catalog(page)).filter((g) => g.id === id)).toHaveLength(1)
  await page.goto(url)
  await expect(page.getByRole('heading', { name: 'きらきら飛行', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'マイゲーム', exact: true }).click()
  await expect(page.getByText('公開済み', { exact: true })).toBeVisible()
})

test('touch layout remains usable at narrow widths', async ({ browser }) => {
  const page = await browser.newPage({
    viewport: { width: 375, height: 812 },
    hasTouch: true,
    isMobile: true,
  })
  await page.goto('http://127.0.0.1:4187/')
  await expect(page.getByRole('heading', { name: 'どんなゲームをつくる？' })).toBeVisible()
  await page.getByRole('button', { name: '検索', exact: true }).tap()
  await page.getByLabel('ゲームを検索').fill('そらねこ')
  await page.getByRole('button', { name: '閉じる' }).tap()
  await page.getByRole('link', { name: 'そらねこジャンプで遊ぶ' }).tap()
  await page.getByRole('button', { name: 'プレイする' }).tap()
  await expect(page.getByRole('button', { name: '一時停止', exact: true })).toBeEnabled()
  await page.frameLocator('iframe').locator('canvas').tap()
  await expect(page.locator('.score b')).not.toHaveText('0')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.close()
})
