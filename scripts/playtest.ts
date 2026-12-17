import { readFile } from 'node:fs/promises'
import { chromium, type Browser } from '@playwright/test'
import { validateCode } from '../shared/validation.ts'
import { maxCoverBytes } from '../shared/model.ts'
import { installedBrowser } from './browser.ts'
import type { AudioPlan } from '../shared/audio.ts'
import { checkAudio } from './audio-check.ts'

export async function launchPlayer() {
  return chromium.launch({
    executablePath: installedBrowser(),
    headless: true,
    chromiumSandbox: process.platform === 'win32',
  })
}

// Load the same isolated player that ships to browsers. No repository JS runs in Node.
export async function playtest(browser: Browser, source: string, audio?: AudioPlan): Promise<Buffer> {
  if (audio) console.log(checkAudio(audio).report)
  const runner = await readFile('public/runner.html', 'utf8')
  const page = await browser.newPage({
    viewport: { width: 960, height: 540 },
    serviceWorkers: 'block',
    acceptDownloads: false,
  })
  const failures: string[] = []
  page.on('pageerror', () => failures.push('Player error'))
  try {
    await page.route('**/*', (route) => {
      const url = route.request().url()
      if (url === 'http://player.invalid/')
        return route.fulfill({
          contentType: 'text/html',
          body: '<style>body{margin:0}iframe{border:0}</style><iframe width="960" height="540" src="/runner.html" sandbox="allow-scripts"></iframe>',
        })
      if (url === 'http://player.invalid/runner.html')
        return route.fulfill({ contentType: 'text/html', body: runner })
      return route.abort()
    })
    await page.goto('http://player.invalid/')
    await page.evaluate(
      ({ code, cues }) => {
        const frame = document.querySelector('iframe')!
        const { port1, port2 } = new MessageChannel()
        let taps = 0
        port1.onmessage = (e) => {
          if (e.data.type === 'frame') {
            document.body.dataset.started = '1'
            if (e.data.drewTap) document.body.dataset.taps = String(++taps)
            if (e.data.over) document.body.dataset.ended = '1'
            if (
              e.data.badCue ||
              e.data.sounds.some((event: string | number[] | { cue: string }) => {
                if (Array.isArray(event)) return false
                return !cues.includes(typeof event === 'string' ? event : event.cue)
              })
            )
              document.body.dataset.missingSound = '1'
          }
          if (e.data.type === 'error') document.body.dataset.failed = '1'
        }
        frame.contentWindow!.postMessage({ type: 'mount', code }, '*', [port2])
      },
      { code: validateCode(source), cues: audio?.sfx.map((cue): string => cue.name) ?? [] },
    )
    await page.waitForFunction(
      () => document.body.dataset.started || document.body.dataset.failed,
      undefined,
      { timeout: 8500 },
    )
    if (await page.getAttribute('body', 'data-failed'))
      throw new Error('Game did not start in isolated player')
    const frame = page.frames().find((f) => f.url().endsWith('runner.html'))!
    const grab = () =>
      frame.evaluate(() => {
        const canvas = document.querySelector('canvas')!
        const copy = document.createElement('canvas')
        copy.width = 800
        copy.height = 450
        const ctx = copy.getContext('2d')!
        ctx.drawImage(canvas, 0, 0, 800, 450)
        const pixels = ctx.getImageData(0, 0, 800, 450).data
        const colors = new Set<number>()
        for (let i = 0; i < pixels.length; i += 64)
          colors.add((pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2])
        return { webp: copy.toDataURL('image/webp', 0.86), colors: colors.size }
      })
    // Do not overwrite the first pointer coordinates or combine the tap with
    // a keypress while a software-rendered frame is still in flight.
    const painted = async (count: number) => {
      await page.waitForFunction(
        (n) => {
          const state = document.body.dataset
          return state.failed || state.ended || Number(state.taps) >= n
        },
        count,
        { timeout: 8000 },
      )
      if (await page.getAttribute('body', 'data-failed')) throw new Error('Game failed during input')
    }
    // Capture the opening scene before synthetic play can spend lives or end a round.
    await page.waitForTimeout(300)
    const start = await grab()
    await page.mouse.click(367, 255)
    await painted(1)
    const tapped = await grab()
    await page.keyboard.press('Space')
    await page.keyboard.down('ArrowRight')
    await page.waitForTimeout(500)
    await page.keyboard.up('ArrowRight')
    await page.mouse.move(280, 320)
    await page.mouse.down()
    await painted(2)
    await page.waitForTimeout(340)
    await page.mouse.up()
    const second = await grab()
    if (failures.length || (await page.getAttribute('body', 'data-failed')))
      throw new Error('Game failed during input')
    if (await page.getAttribute('body', 'data-missing-sound'))
      throw new Error('The game requested a missing or invalid sound effect')
    if (second.colors < 3) throw new Error('Empty canvas after input')
    if (second.webp === start.webp && (tapped.colors < 3 || tapped.webp === start.webp))
      throw new Error('No visible response to input')
    const cover = start.colors >= 3 ? start : second
    const data = Buffer.from(cover.webp.split(',')[1], 'base64')
    if (!data.length || data.length > maxCoverBytes || data.toString('ascii', 8, 12) !== 'WEBP')
      throw new Error('Cover exceeds size limit')
    return data
  } finally {
    await page.close()
  }
}
