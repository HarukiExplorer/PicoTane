import { add, key, pitch, samples, master } from './instruments.ts'
import { arrange } from './arrangement.ts'
import { isAudioPlan, type AudioPlan, type Cue, type Music } from './audio.ts'

// The same deterministic renderer runs in the trusted player worker and CI.
// It accepts a bounded score, never a program, URL, sample or audio graph.
export { sampleRate } from './instruments.ts'
export interface SoundBank {
  music: Float32Array | null
  right?: Float32Array
  effects: Partial<Record<Cue, Float32Array>>
}

function renderMusic(score: Music) {
  const chords = score.chords.split(' ')
  const melody = score.melody.split(' ')
  const bars = Math.max(chords.length, Math.ceil(melody.length / 8))
  const beat = 60 / score.bpm
  const mix = new Float32Array(samples(beat * bars * 4))
  for (let bar = 0; bar < bars; bar++) {
    const chord = chords[bar % chords.length]
    const root = 36 + key(chord)
    const third = chord.endsWith('m') ? 3 : 4
    const time = bar * 4 * beat
    // Keep the accompaniment in close position below the lead.
    for (const offset of [0, third, 7]) {
      const note = root + offset
      add(mix, time, 'pad', note < 45 ? note + 24 : note + 12, beat * 4 + 0.18, 0.073)
    }
    add(mix, time, 'bass', root, beat * 1.5, 0.33)
    add(mix, time + beat * 2, 'bass', root + 7, beat * 0.84, 0.23)
    add(mix, time + beat * 3.5, 'bass', root + 12, beat * 0.43, 0.14)
    for (let i = 0; i < 16; i++) {
      const part = score.beat[i]
      if (part === 'k' || part === 'h' || part === 's') {
        add(
          mix,
          time + (i * beat) / 4,
          part,
          36,
          part === 'h' ? 0.09 : 0.26,
          part === 'k' ? 0.42 : part === 's' ? 0.24 : 0.14,
        )
      }
    }
    for (let i = 0; i < 8; i++) {
      const n = bar * 8 + i
      const token = melody[n % melody.length]
      if (token === '.' || token === '-') continue
      let ticks = 1
      while (ticks < melody.length && melody[(n + ticks) % melody.length] === '-') ticks++
      const duration = beat * 0.5 * ticks + (score.voice === 'bell' ? 0.53 : 0.075)
      const when = time + i * beat * 0.5
      const note = pitch(token)
      add(mix, when, score.voice, note, duration, i % 2 === 0 ? 0.42 : 0.35)
      add(mix, when + beat * 0.75, score.voice, note, Math.min(duration, 0.6), 0.073)
    }
  }
  return master(mix, 0.36)
}

export function renderAudio(plan: AudioPlan): SoundBank {
  if (!isAudioPlan(plan)) throw Error('Invalid audio plan')
  const bank: SoundBank = { music: null, effects: {} }
  if (plan.bgm) {
    if (plan.version === 1) bank.music = renderMusic(plan.bgm)
    else [bank.music, bank.right] = arrange(plan.bgm)
  }
  for (const cue of plan.sfx) {
    const notes = cue.notes.split(' ')
    const step = cue.stepMs / 1000
    const release: Partial<Record<typeof cue.voice, number>> = {
      bell: 0.28,
      glass: 0.29,
      shimmer: 0.26,
      impact: 0.32,
      rumble: 0.68,
      whoosh: 0.62,
      bubble: 0.16,
      laser: 0.19,
      spring: 0.24,
      strings: 0.29,
      click: 0.04,
    }
    const tail = Math.min(release[cue.voice] ?? 0.105, 1.19 - notes.length * step)
    const out = new Float32Array(samples(step * notes.length + tail) + 1)
    notes.forEach((note, i) => add(out, i * step, cue.voice, pitch(note), step + tail, 1))
    bank.effects[cue.name] = master(out, 0.39)
  }
  return bank
}
