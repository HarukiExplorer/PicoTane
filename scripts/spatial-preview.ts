import { createStage } from '../shared/spatial.ts'
import { launchPlayer } from './playtest.ts'
import type { AudioPlan, Cue } from '../shared/audio.ts'
import { sampleRate, type SoundBank } from '../shared/synth.ts'

export type Stereo = [Float32Array, Float32Array]
export async function renderSpatial(plan: AudioPlan, bank: SoundBank) {
  const clips = new Map<Cue, Stereo>()
  if (!plan.sfx.length) return clips
  if (plan.version === 1) {
    for (const cue of plan.sfx) {
      const pcm = bank.effects[cue.name]!
      clips.set(cue.name, [pcm, pcm])
    }
    return clips
  }
  const browser = await launchPlayer()
  try {
    const page = await browser.newPage({ offline: true, serviceWorkers: 'block' })
    // Only the locally built, self-contained platform graph runs on this blank page.
    // Scores are sent separately as data. No game source is read or evaluated.
    await page.addScriptTag({ content: 'globalThis.makeStage = ' + createStage.toString() })
    for (const cue of plan.sfx) {
      const pcm = bank.effects[cue.name]!
      const result = await page.evaluate(
        async ({ rate, mono, motion }) => {
          const context = new OfflineAudioContext(2, mono.length + Math.ceil(rate * 0.78), rate)
          const setup = (globalThis as typeof globalThis & { makeStage: typeof createStage }).makeStage
          const stage = setup(context, context.destination)
          const source = context.createBufferSource()
          source.buffer = context.createBuffer(1, mono.length, rate)
          source.buffer.getChannelData(0).set(mono)
          stage.place(source, motion)
          source.start()
          const buffer = await context.startRendering()
          return [Array.from(buffer.getChannelData(0)), Array.from(buffer.getChannelData(1))]
        },
        { rate: sampleRate, mono: Array.from(pcm), motion: cue.motion! },
      )
      clips.set(cue.name, [Float32Array.from(result[0]), Float32Array.from(result[1])])
    }
  } finally {
    await browser.close()
  }
  return clips
}
