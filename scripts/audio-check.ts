import { renderAudio, sampleRate } from '../shared/synth.ts'
import type { AudioPlan } from '../shared/audio.ts'

export function measure(pcm: Float32Array, loop = false) {
  let peak = 0,
    power = 0
  for (const sample of pcm) {
    if (!Number.isFinite(sample)) throw Error('Non-finite audio')
    peak = Math.max(peak, Math.abs(sample))
    power += sample * sample
  }
  const rms = Math.sqrt(power / pcm.length)
  if (!pcm.length || rms < 0.001 || peak > 0.4 || pcm.length > sampleRate * (loop ? 30 : 1.2))
    throw Error('Silent, overloaded or overlong audio')
  const seam = Math.abs(pcm[0] - pcm[pcm.length - 1])
  if (loop && seam > 0.15) throw Error('Discontinuous audio loop')
  return { seconds: pcm.length / sampleRate, peak, rms, seam }
}

export function checkAudio(plan: AudioPlan) {
  const bank = renderAudio(plan)
  const music = bank.music ? measure(bank.music, true) : null
  if (bank.right) {
    const right = measure(bank.right, true)
    if (right.seconds !== music?.seconds) throw Error('Unequal channel lengths')
  }
  const effects = Object.entries(bank.effects)
  for (const [, clip] of effects) measure(clip)
  if (plan.sfx.length !== effects.length) throw Error('Missing effect')
  const report =
    'Audio check — ' +
    (music
      ? music.seconds.toFixed(2) +
        's loop, peak ' +
        music.peak.toFixed(3) +
        ', RMS ' +
        music.rms.toFixed(3) +
        ', seam ' +
        music.seam.toFixed(4)
      : 'no loop') +
    ', ' +
    effects.length +
    ' effects' +
    (bank.right ? ' (stereo)' : '')
  return { bank, report }
}
