import { isAudioPlan, type AudioPlan, type Cue, type Music, type Voice } from './audio.ts'

// The same deterministic renderer runs in the trusted player worker and CI.
// It accepts a bounded score, never a program, URL, sample or audio graph.
export const sampleRate = 24_000
export interface SoundBank {
  music: Float32Array | null
  effects: Partial<Record<Cue, Float32Array>>
}

const tau = Math.PI * 2
const samples = (seconds: number) => Math.round(seconds * sampleRate)
const semitones: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
function key(note: string) {
  return semitones[note[0]] + (note[1] === '#' ? 1 : note[1] === 'b' ? -1 : 0)
}
function pitch(note: string) {
  return 12 * (Number(note.at(-1)) + 1) + key(note)
}
type Part = Voice | 'pad' | 'bass' | 'k' | 's' | 'h'

// A note can end past the final bar. Fold its release into the first bar,
// so the tail is continuous at the loop boundary.
function add(out: Float32Array, at: number, part: Part, midi: number, duration: number, level: number) {
  const start = samples(at)
  const size = samples(duration)
  const f = 440 * 2 ** ((midi - 69) / 12)
  const phase = (tau * f) / sampleRate
  const attack = part === 'pad' ? 0.09 : part === 'flute' ? 0.025 : 0.004
  const release = part === 'pad' ? 0.21 : 0.04
  let seed = (start + 13 * midi + 3) >>> 0
  let previous = 0
  for (let i = 0; i < size; i++) {
    const t = i / sampleRate
    const x = phase * i
    const envelope = Math.min(1, t / attack, (size - 1 - i) / (sampleRate * release))
    let value = 0
    switch (part) {
      case 'bell':
        value =
          (Math.sin(x) +
            0.33 * Math.sin(2.01 * x) * Math.exp(-7 * t) +
            0.18 * Math.sin(3.97 * x) * Math.exp(-12 * t)) *
          Math.exp(-4.6 * t)
        break
      case 'pluck':
        value = (Math.sin(x) + 0.36 * Math.sin(2 * x) + 0.19 * Math.sin(3 * x)) * Math.exp(-7 * t)
        break
      case 'flute':
        value = (Math.sin(x + 0.1 * Math.sin(tau * 5 * t)) + 0.09 * Math.sin(2 * x)) * Math.exp(-1.1 * t)
        break
      case 'chip':
        value = (Math.sin(x) + 0.27 * Math.sin(3 * x) + 0.15 * Math.sin(5 * x)) * Math.exp(-3.4 * t)
        break
      case 'bass':
        value = (Math.sin(x) + 0.21 * Math.sin(2 * x)) * Math.exp(-5 * t)
        break
      case 'pad':
        value = (Math.sin(x) + Math.sin(x * 1.003)) * 0.5
        break
      case 'k':
        value = Math.sin(tau * (54 * t + 2.1 * (1 - Math.exp(-54 * t)))) * Math.exp(-14 * t)
        break
      default: {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
        const white = seed / 2147483648 - 1
        const noise = (white - previous) * 0.5
        previous = white
        value =
          part === 'h'
            ? noise * Math.exp(-55 * t)
            : part === 's'
              ? (noise + 0.32 * Math.sin(tau * 185 * t)) * Math.exp(-22 * t)
              : (0.7 * white + 0.3 * Math.sin(x)) * Math.exp(-16 * t)
      }
    }
    const index = (start + i) % out.length
    out[index] += value * envelope * level
  }
}

function master(out: Float32Array, limit: number) {
  let peak = 0
  for (const sample of out) peak = Math.max(peak, Math.abs(sample))
  if (!Number.isFinite(peak) || peak < 0.001) throw Error('Invalid or silent audio')
  const gain = limit / peak
  for (let i = 0; i < out.length; i++) out[i] *= gain
  return out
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
  const bank: SoundBank = { music: plan.bgm ? renderMusic(plan.bgm) : null, effects: {} }
  for (const cue of plan.sfx) {
    const notes = cue.notes.split(' ')
    const step = cue.stepMs / 1000
    const tail = cue.voice === 'bell' ? 0.28 : 0.105
    const out = new Float32Array(samples(step * notes.length + tail) + 1)
    notes.forEach((note, i) => add(out, i * step, cue.voice, pitch(note), step + tail, 1))
    bank.effects[cue.name] = master(out, 0.39)
  }
  return bank
}
