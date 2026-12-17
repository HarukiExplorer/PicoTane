import { test, expect } from '@playwright/test'
import { exampleAudio } from '../../scripts/audio-plan'
import { playtest } from '../../scripts/playtest'
import { renderAudio } from '../../shared/synth'
import { waitForLocalPreview } from './preview'

declare global {
  interface Window {
    audioProbe: () => { state: string; loops: number; clips: number; lastClip: number; peak: number }
  }
}

test('a local score plays in the trusted mixer with independent volumes and transport', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  // Observe actual Web Audio nodes and output buffers, without substituting a mock player.
  await page.addInitScript(() => {
    if (window !== window.top) return
    const create = AudioContext.prototype.createGain
    let analyser: AnalyserNode | undefined,
      context: AudioContext | undefined,
      loops = 0,
      clips = 0,
      lastClip = 0
    AudioContext.prototype.createGain = function () {
      const gain = create.call(this)
      if (!analyser) {
        context = this
        analyser = this.createAnalyser()
        gain.connect(analyser)
      }
      return gain
    }
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.loop) loops++
      else {
        clips++
        lastClip = this.buffer!.length
      }
      start.apply(this, args)
    }
    window.audioProbe = () => {
      const data = new Float32Array(2048)
      analyser?.getFloatTimeDomainData(data)
      return {
        state: context?.state ?? 'none',
        loops,
        clips,
        lastClip,
        peak: Math.max(...data.map(Math.abs)),
      }
    }
  })
  const probe = () => page.evaluate(() => window.audioProbe())
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/')
  await page
    .getByLabel('ゲームのアイデア')
    .fill('「夜空のゼリー」ゼリーをつなぐパズル。BGMと効果音をつけて')
  await button('ゲームをつくる').click()
  await page.waitForURL('**/projects/*')
  await waitForLocalPreview(page)
  const [, , id, sha] = new URL(page.url()).pathname.split('/')
  const meta = await (await page.request.get('/api/preview/' + id + '/' + sha)).json()
  expect(meta.audio).toEqual(exampleAudio)
  expect((await probe()).state).toBe('none')
  const sources: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/game.js')) sources.push(r.url())
  })
  await button('音量調整').click()
  await button('クリアの効果音を試聴').click()
  await expect.poll(async () => (await probe()).clips).toBe(1)
  await button('BGMを試聴').click()
  await expect.poll(async () => (await probe()).loops).toBe(1)
  await expect.poll(async () => (await probe()).peak).toBeGreaterThan(0.002)
  await button('BGMを停止').click()
  await expect.poll(async () => (await probe()).peak).toBeLessThan(0.0001)
  expect(sources).toEqual([])
  await button('プレイする').click()
  await expect(button('一時停止')).toBeEnabled()
  await expect.poll(async () => (await probe()).loops).toBe(2)
  expect(sources).toHaveLength(1)
  await expect.poll(async () => (await probe()).peak).toBeGreaterThan(0.002)
  await button('一時停止').click()
  await expect.poll(async () => (await probe()).state).toBe('suspended')
  await button('再開する').click()
  await expect.poll(async () => (await probe()).state).toBe('running')
  await button('ミュート').click()
  await expect.poll(async () => (await probe()).peak).toBeLessThan(0.0001)
  await button('音を出す').click()
  await expect.poll(async () => (await probe()).peak).toBeGreaterThan(0.002)
  await button('音量調整').click()
  const music = page.getByLabel('BGMの音量')
  await music.press('Home')
  await expect(music).toHaveValue('0')
  await expect.poll(async () => (await probe()).peak).toBeLessThan(0.0001)
  await page.getByLabel('効果音の音量').press('End')
  await expect(page.getByLabel('効果音の音量')).toHaveValue('100')
  await button('音量調整').click()
  const screen = page.frameLocator('iframe').locator('canvas')
  const box = await screen.boundingBox()
  await screen.click({ position: { x: (box!.width * 367) / 960, y: (box!.height * 255) / 540 } })
  await expect.poll(async () => (await probe()).clips).toBe(2)
  await expect(page.locator('.score b')).not.toHaveText('0')
  await button('リスタート').click()
  await expect.poll(async () => (await probe()).loops).toBe(3)
  await expect.poll(async () => (await probe()).peak).toBeLessThan(0.0001)
  await page.setViewportSize({ width: 360, height: 830 })
  await button('音量調整').click()
  await expect(music).toHaveValue('0')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await music.press('End')
  await expect.poll(async () => (await probe()).peak).toBeGreaterThan(0.002)
  // Use a one-tap test round to check both automatic endings in the real mixer.
  const bank = renderAudio(exampleAudio)
  await page.route('**/game.js', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: 'function createGame(api) { return function tick() { if (api.input.tap) api.end(api.input.x < 480) } }',
    }),
  )
  for (const ending of ['win', 'lose'] as const) {
    await button('リスタート').click()
    await expect.poll(async () => (await probe()).loops).toBe(ending === 'win' ? 4 : 5)
    await expect.poll(async () => (await probe()).peak).toBeGreaterThan(0.002)
    const bounds = await screen.boundingBox()
    await screen.click({
      position: { x: bounds!.width * (ending === 'win' ? 0.25 : 0.75), y: bounds!.height / 2 },
    })
    await expect(page.locator('.game-overlay b')).toHaveText(
      ending === 'win' ? 'クリア！' : 'ゲームオーバー',
    )
    await expect.poll(async () => (await probe()).lastClip).toBe(bank.effects[ending]!.length)
    await expect.poll(async () => (await probe()).peak).toBeLessThan(0.0001)
  }
  await button('ホーム').click()
  await expect.poll(async () => (await probe()).state).toBe('closed')
  expect(errors).toEqual([])
})

test('candidate playtest rejects a missing cue and accepts the declared one', async ({ browser }) => {
  const game = `function createGame(api) {
    let x=0
    return function tick(dt){
      const c=api.ctx
      c.fillStyle='midnightblue'
      c.fillRect(0,0,960,540)
      c.fillStyle='lime'
      c.fillRect(10,20,60,60)
      c.fillStyle='orange'
      x+=dt*50
      c.fillRect(x,120,75,75)
      if(api.input.tap)api.sfx('collect')
    }
  }`
  await expect(playtest(browser, game, { version: 1, bgm: null, sfx: [] })).rejects.toThrow(
    'missing or invalid sound effect',
  )
  const image = await playtest(browser, game, exampleAudio)
  expect(image.toString('ascii', 8, 12)).toBe('WEBP')
})
