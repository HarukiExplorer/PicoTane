import type { Voice } from './audio.ts'
export const sampleRate = 24_000
const tau = Math.PI * 2
export const samples = (seconds: number) => Math.round(seconds * sampleRate)
const semitones: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
export function key(note: string) {
  return semitones[note[0]] + (note[1] === '#' ? 1 : note[1] === 'b' ? -1 : 0)
}
export function pitch(note: string) {
  return 12 * (Number(note.at(-1)) + 1) + key(note)
}
export type Part = Voice | 'pad' | 'bass' | 'k' | 's' | 'h'

// A note can end past the final bar. Fold its release into the first bar,
// so the tail is continuous at the loop boundary.
export function add(
  out: Float32Array,
  at: number,
  part: Part,
  midi: number,
  duration: number,
  level: number,
) {
  const start = samples(at)
  const size = samples(duration)
  const f = 440 * 2 ** ((midi - 69) / 12)
  const phase = (tau * f) / sampleRate
  const attack =
    part === 'strings'
      ? 0.055
      : part === 'click' || part === 'impact'
        ? 0.001
        : part === 'pad'
          ? 0.09
          : part === 'flute'
            ? 0.025
            : 0.004
  const release = part === 'pad' ? 0.21 : 0.04
  let seed = (start + 13 * midi + 3) >>> 0
  let previous = 0,
    filtered = 0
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
      case 'keys':
        // A mellow electric piano with a short, brighter hammer attack.
        value =
          (Math.sin(x + 1.28 * Math.sin(2 * x) * Math.exp(-10 * t)) + 0.16 * Math.sin(2.006 * x)) *
          Math.exp(-2.7 * t)
        break
      case 'strings':
        value =
          (Math.sin(x + 0.14 * Math.sin(tau * 5.2 * t)) +
            0.42 * Math.sin(x * 0.995) +
            0.37 * Math.sin(2 * x) +
            0.18 * Math.sin(3.01 * x) +
            0.1 * Math.sin(4.02 * x)) *
          (0.54 + 0.12 * Math.sin(tau * 1.4 * t)) *
          Math.exp(-0.36 * t)
        break
      case 'glass':
        value =
          (Math.sin(x + 0.15 * Math.sin(x * 1.5)) +
            0.36 * Math.sin(x * 2.71) * Math.exp(-4 * t) +
            0.21 * Math.sin(x * 4.02) * Math.exp(-8 * t)) *
          Math.exp(-2.3 * t)
        break
      case 'marimba':
        value =
          Math.sin(x) * Math.exp(-6.2 * t) +
          0.48 * Math.sin(x * 3.998) * Math.exp(-27 * t) +
          0.26 * Math.sin(x * (f < 1100 ? 9.03 : 3.12)) * Math.exp(-48 * t)
        break
      case 'saw':
        value =
          (Math.sin(x) +
            0.56 * Math.sin(x * 1.008) +
            0.46 * Math.sin(x * 2) +
            0.31 * Math.sin(x * 3) +
            0.2 * Math.sin(4 * x) +
            0.13 * Math.sin(x * 5)) *
          0.57 *
          Math.exp(-1.75 * t)
        break
      case 'square':
        value =
          (Math.sin(x) +
            0.38 * Math.sin(3 * x) +
            0.24 * Math.sin(5 * x) +
            (f < 1500 ? 0.13 * Math.sin(7 * x) : 0)) *
          Math.exp(-1.8 * t)
        break
      case 'bubble':
        value =
          (Math.sin(x * (0.6 + 2.9 * t)) + 0.23 * Math.sin(x * (1.16 + 5.7 * t))) * Math.exp(-14 * t) +
          0.22 * Math.sin(x * 1.83) * Math.exp(-75 * Math.abs(t - 0.094))
        break
      case 'shimmer':
        value =
          (Math.sin(x + 1.7 * Math.sin(1.43 * x) * Math.exp(-6 * t)) +
            0.59 * Math.sin(x * 1.503) +
            0.35 * Math.sin(2.014 * x)) *
          Math.exp(-5.7 * t)
        break
      case 'spring':
        value = Math.sin(x + f * 0.085 * Math.sin(48 * t) * Math.exp(-6 * t)) * Math.exp(-7.5 * t)
        break
      case 'laser': {
        const zap = tau * f * (0.19 * t + 0.12 * (1 - Math.exp(-16 * t)))
        value = (Math.sin(zap + 1.07 * Math.sin(2 * zap)) + 0.28 * Math.sin(zap * 0.5)) * Math.exp(-9 * t)
        break
      }
      case 'click':
        value =
          (0.82 * Math.sin(x * 1.5) + 0.51 * Math.sin(x * 3.25) + 0.25 * Math.sin(x * 0.5)) *
          Math.exp(-76 * t)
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
        filtered += (0.07 + 0.32 * Math.sin((Math.PI * i) / size) ** 2) * (white - filtered)
        if (part === 'impact') {
          const thud = tau * (52 * t + 1.65 * (1 - Math.exp(-77 * t)))
          value =
            0.92 * Math.sin(thud) * Math.exp(-10 * t) +
            0.66 * white * Math.exp(-35 * t) +
            0.24 * Math.sin(x * 2.43) * Math.exp(-19 * t)
        } else if (part === 'rumble') {
          const deep = tau * (39 * t + 3.1 * (1 - Math.exp(-8 * t)))
          value =
            (0.65 * Math.sin(deep) + 0.27 * Math.sin(deep * 1.55) + 0.4 * filtered + 0.12 * white) *
            Math.exp(-3.9 * t)
        } else if (part === 'whoosh') {
          const fraction = i / size
          const swell = Math.sin(Math.PI * fraction) ** 2
          const whistle = tau * f * (1.28 * t - 0.46 * t * fraction)
          value =
            (filtered * 2.7 + noise * 0.16 + 0.07 * Math.sin(whistle) + 0.12 * Math.sin(whistle * 0.28)) *
            swell
        } else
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

export function master(out: Float32Array, limit: number) {
  let peak = 0
  for (const sample of out) peak = Math.max(peak, Math.abs(sample))
  if (!Number.isFinite(peak) || peak < 0.001) throw Error('Invalid or silent audio')
  const gain = limit / peak
  for (let i = 0; i < out.length; i++) out[i] *= gain
  return out
}
