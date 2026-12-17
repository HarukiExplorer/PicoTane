import { test, expect } from '@playwright/test'
import { exampleAudio } from '../../scripts/audio-plan'
import { playtest } from '../../scripts/playtest'
import { renderAudio } from '../../shared/synth'
import { renderSpatial } from '../../scripts/spatial-preview'
import { waitForLocalPreview } from './preview'

declare global {
  interface Window {
    audioProbe: () => {
      state: string
      loops: number
      clips: number
      lastClip: number
      peak: number
      panners: string[]
      channels: number
    }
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
      lastClip = 0,
      channels = 0
    const panners: PannerNode[] = []
    const createPanner = AudioContext.prototype.createPanner
    AudioContext.prototype.createPanner = function () {
      const node = createPanner.call(this)
      panners.push(node)
      return node
    }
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
      if (this.loop) {
        loops++
        channels = this.buffer!.numberOfChannels
      } else {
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
        channels,
        panners: panners.map((p) => p.panningModel),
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
  const space = button('空間オーディオ')
  await expect(space).toHaveAttribute('aria-pressed', 'true')
  await button('クリアの効果音を試聴').click()
  await expect.poll(async () => (await probe()).clips).toBe(1)
  expect((await probe()).panners).toEqual(['HRTF'])
  await space.click()
  await expect(space).toHaveAttribute('aria-pressed', 'false')
  await button('ジャンプの効果音を試聴').click()
  await expect.poll(async () => (await probe()).clips).toBe(2)
  expect((await probe()).panners).toEqual(['HRTF'])
  await space.click()
  await button('BGMを試聴').click()
  await expect.poll(async () => (await probe()).loops).toBe(1)
  expect((await probe()).channels).toBe(2)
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
  await expect.poll(async () => (await probe()).clips).toBe(3)
  expect((await probe()).panners).toEqual(['HRTF', 'HRTF'])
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

test('the home sampler compares styles and revises the idea without submitting or loading a game', async ({
  page,
}) => {
  const requests: string[] = []
  await page.addInitScript(() => {
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      const root = document.documentElement
      const key = this.loop ? 'loops' : 'clips'
      root.dataset[key] = String(Number(root.dataset[key] ?? 0) + 1)
      start.apply(this, args)
    }
  })
  page.on('request', (request) => {
    if (request.method() === 'POST' || request.url().endsWith('/game.js')) requests.push(request.url())
  })
  await page.goto('/#sound')
  const dialog = page.getByRole('dialog', { name: 'サウンドを試す' })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await expect(dialog).toBeVisible()
  const html = page.locator('html')
  await expect(html).not.toHaveAttribute('data-loops', /./)
  await button('アンビエントを試聴').click()
  await expect(html).toHaveAttribute('data-loops', '1')
  await button('ジャンプの効果音を試聴').click()
  await expect(html).toHaveAttribute('data-clips', '1')
  await button('アンビエントを停止').click()
  await button('閉じる').click()
  await expect(dialog).toHaveCount(0)
  const idea = page.getByLabel('ゲームのアイデア')
  await idea.fill('夜空を飛ぶゲーム')
  for (const [i, label] of ['シンセウェーブ', 'ボサノバ'].entries()) {
    await button('サウンドを試す').click()
    await page.setViewportSize({ width: 360, height: 740 })
    await button(label + 'を試聴').click()
    await expect(html).toHaveAttribute('data-loops', String(i + 2))
    expect(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true)
    await button(label + 'をアイデアに追加').click()
    await expect(idea).toHaveValue('夜空を飛ぶゲーム\nBGMは' + label + '。動きのある立体効果音をつけて。')
  }
  expect(requests).toEqual([])
})

test('a listener can switch a published legacy game to a spatial score and return to the original', async ({
  page,
}) => {
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  await page.addInitScript(() => {
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      document.documentElement.dataset[this.loop ? 'bgm' : 'effect'] = 'on'
      start.apply(this, args)
    }
    const tone = OscillatorNode.prototype.start
    OscillatorNode.prototype.start = function (...args) {
      document.documentElement.dataset.oscillator = 'on'
      tone.apply(this, args)
    }
  })
  await page.goto('/play/jelly-pop')
  await btn('音量調整').click()
  const select = page.getByLabel('サウンドアレンジ')
  await expect(select).toHaveValue('')
  await expect(page.getByLabel('BGMの音量')).toHaveCount(0)
  await select.selectOption('orchestral')
  await expect(btn('空間オーディオ')).toBeVisible()
  await btn('プレイする').click()
  const html = page.locator('html')
  await expect(html).toHaveAttribute('data-bgm', 'on')
  const canvas = page.frameLocator('iframe').locator('canvas')
  const collect = async () => {
    const box = await canvas.boundingBox()
    await canvas.click({ position: { x: (box!.width * 367) / 960, y: (box!.height * 255) / 540 } })
  }
  await collect()
  await expect(html).toHaveAttribute('data-effect', 'on')
  await expect(html).not.toHaveAttribute('data-oscillator', 'on')
  await btn('音量調整').click()
  await select.selectOption('')
  await btn('リスタート').click()
  await expect(btn('一時停止')).toBeEnabled()
  await collect()
  await expect(html).toHaveAttribute('data-oscillator', 'on')
  await page.reload()
  await btn('音量調整').click()
  await expect(select).toHaveValue('')
})

test('the headphone mix moves a passing effect across both channels and preserves its tail', async () => {
  const plan = { ...exampleAudio, bgm: null, sfx: exampleAudio.sfx.filter((s) => s.name === 'jump') }
  const bank = renderAudio(plan)
  const [left, right] = (await renderSpatial(plan, bank)).get('jump')!
  const dry = bank.effects.jump!.length
  const rms = (channel: Float32Array, start: number, end: number) => {
    const excerpt = channel.slice(Math.floor(dry * start), Math.floor(dry * end))
    return Math.sqrt(excerpt.reduce((n, x) => n + x * x, 0) / excerpt.length)
  }
  expect(rms(left, 0.12, 0.32)).toBeGreaterThan(rms(right, 0.12, 0.32) * 1.18)
  expect(rms(right, 0.62, 0.84)).toBeGreaterThan(rms(left, 0.62, 0.84) * 1.18)
  expect(rms(right, 1, 1.1)).toBeGreaterThan(0.00001)
  for (const channel of [left, right])
    expect(channel.every((n) => Number.isFinite(n) && Math.abs(n) < 1)).toBe(true)
})

test('playtesting sees a transient tap response and still rejects an unchanged canvas', async ({
  browser,
}) => {
  const game = `function createGame(api){
    let selected=false
    return function tick(){
      const c=api.ctx
      if(api.input.tap)selected=api.input.x>350
      if(api.input.pressed.Space)selected=false
      c.fillStyle='midnightblue'
      c.fillRect(0,0,960,540)
      c.fillStyle='orange'
      c.fillRect(10,10,100,80)
      c.fillStyle=selected?'lime':'pink'
      c.fillRect(300,200,140,100)
    }
  }`
  const cover = await playtest(browser, game)
  expect(cover.toString('ascii', 8, 12)).toBe('WEBP')
  await expect(
    playtest(browser, game.replace('selected=api.input.x>350', 'selected=false')),
  ).rejects.toThrow('No visible response')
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
      if(api.input.tap)api.sfx('collect',api.input.x,api.input.y)
    }
  }`
  await expect(playtest(browser, game, { version: 1, bgm: null, sfx: [] })).rejects.toThrow(
    'missing or invalid sound effect',
  )
  const image = await playtest(browser, game, exampleAudio)
  expect(image.toString('ascii', 8, 12)).toBe('WEBP')
})
