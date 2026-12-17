import type { Music } from './audio.ts'
import { add, key, pitch, samples, type Part } from './instruments.ts'

// Fixed-size stems keep the render bounded even for a dense eight-bar score.
// Bass and kick stay centered. The remaining parts occupy different positions.
export function arrange(score: Music): [Float32Array, Float32Array] {
  const style = score.style!
  const chords = score.chords.split(' ')
  const melody = score.melody.split(' ')
  const bars = Math.max(chords.length, Math.ceil(melody.length / 8))
  const beat = 60 / score.bpm
  const length = samples(bars * 4 * beat)
  const bus = () => new Float32Array(length)
  const center = bus(),
    left = bus(),
    right = bus(),
    lead = bus()
  const ambient = style === 'ambient'
  const water = style === 'aquatic'
  const swing = style === 'bossa'
  const epic = style === 'orchestral'
  const retro = style === 'arcade'
  const synth = style === 'synthwave'
  function play(out: Float32Array, at: number, part: Part, note: number, beats: number, level: number) {
    add(out, at * beat, part, note, beats * beat, level)
  }
  for (let bar = 0; bar < bars; bar++) {
    const chord = chords[bar % chords.length]
    const root = 36 + key(chord)
    const minor = chord.endsWith('m')
    const notes = [root, root + (minor ? 3 : 4), root + 7, root + 12]
    const start = bar * 4
    if (ambient || water) {
      for (let n = 0; n < 3; n++) {
        play(n === 1 ? left : right, start + n * 0.21, 'pad', notes[n] + (n === 0 ? 24 : 12), 4.6, 0.142)
        play(
          n === 1 ? right : left,
          start + 0.61 + n * 0.24,
          water ? 'keys' : 'strings',
          notes[n] + 24,
          3.85,
          0.082,
        )
      }
      play(center, start, 'pad', root, 4.22, 0.23)
      if (water)
        for (const [i, n] of [0, 2, 1, 3].entries())
          play(i % 2 ? left : right, start + 0.25 + i, 'marimba', notes[n] + 12, 0.8, 0.21)
      else play(bar % 2 ? left : right, start + 2.5, 'glass', root + 31, 1.37, 0.13)
    } else if (swing) {
      for (const [offset, note] of [
        [0, 0],
        [1.55, 2],
        [2, 2],
        [3.55, 0],
      ]) {
        play(center, start + offset, 'bass', notes[note], offset % 1 ? 0.36 : 0.96, 0.39)
      }
      for (const t of bar % 2 ? [0.08, 0.83, 2.08, 2.82, 3.56] : [0, 0.78, 1.55, 2.54, 3.24]) {
        for (let n = 0; n < 3; n++)
          play(
            n === 1 ? right : left,
            start + t + n * 0.022,
            'pluck',
            notes[n] + (n ? 12 : 24),
            0.52,
            0.185,
          )
      }
      play(right, start + 1.8, 'keys', root + 22, 0.91, 0.094)
    } else if (epic) {
      for (let n = 0; n < 3; n++) {
        play(n === 0 ? left : right, start, 'strings', notes[n] + 12, 4.14, 0.175)
        play(n === 0 ? right : left, start + 0.055, 'strings', notes[n] + 24, 3.66, 0.089)
      }
      for (const i of [0, 1.5, 2, 2.5, 3.5]) {
        play(center, start + i, 'bass', root + (i === 2 ? 7 : 0), 0.65, 0.48)
        play(i % 1 ? left : right, start + i, 'strings', root + (i === 2 ? 19 : 12), 0.42, 0.22)
      }
    } else {
      for (let i = 0; i < 8; i++) {
        const degree = (synth ? [0, 0, 3, 0, 0, 2, 0, 3] : [0, 3, 2, 3, 0, 2, 0, 3])[i]
        play(
          center,
          start + i * 0.5,
          synth ? 'saw' : 'square',
          notes[degree],
          synth ? 0.44 : 0.32,
          i % 2 ? 0.2 : 0.29,
        )
      }
      if (synth) {
        for (let n = 0; n < 3; n++)
          play(n % 2 ? left : right, start + 0.23, 'pad', notes[n] + 12, 3.88, 0.105)
      }
      for (let i = 0; i < 16; i++) {
        if (synth && i % 2 === 0) continue
        const degree = (synth ? [0, 1, 2, 3, 1, 2, 0, 2] : [0, 1, 2, 3, 2, 1, 0, 2])[
          (synth ? (i - 1) / 2 : i) % 8
        ]
        play(
          (i + bar) % 4 < 2 ? left : right,
          start + i * 0.25,
          synth ? 'pluck' : 'square',
          notes[degree] + 12,
          synth ? 0.41 : 0.17,
          synth ? 0.19 : 0.102,
        )
      }
    }
    for (let i = 0; i < 16; i++) {
      const part = score.beat[i]
      const t = start + i * 0.25 + (swing && i % 2 ? 0.037 : 0)
      if (part === 'k') play(center, t, 'k', 36, 0.54, epic ? 0.6 : swing ? 0.26 : 0.45)
      if (part === 's')
        play(
          swing ? right : center,
          t,
          swing ? 'click' : epic ? 'impact' : 's',
          swing ? 79 : 45,
          swing ? 0.12 : 0.45,
          swing ? 0.23 : 0.28,
        )
      if (part === 'h') play(i % 4 ? left : right, t, 'h', 36, i % 4 ? 0.12 : 0.19, ambient ? 0.043 : 0.12)
    }
    for (let i = 0; i < 8; i++) {
      const n = bar * 8 + i
      const token = melody[n % melody.length]
      if (token === '.' || token === '-') continue
      let ticks = 1
      while (ticks < melody.length && melody[(n + ticks) % melody.length] === '-') ticks++
      const t = start + i * 0.5 + (swing && i % 2 ? 0.07 : 0)
      const duration = ticks * 0.5 + (ambient ? 0.76 : water ? 0.31 : epic ? 0.11 : retro ? -0.11 : 0)
      const note = pitch(token)
      play(lead, t, score.voice, note, duration, (i % 2 ? 0.39 : 0.45) * (retro ? 0.84 : 1))
      if (epic && i % 4 === 0) play(right, t + 0.04, 'flute', note - 12, duration, 0.185)
    }
  }
  const delay = samples(beat * (ambient ? 0.75 : swing ? 0.33 : retro ? 0.25 : 0.5))
  const spread = ambient ? 0.4 : water ? 0.32 : retro ? 0.13 : synth ? 0.29 : epic ? 0.22 : 0.16
  let peak = 0
  for (let i = 0; i < length; i++) {
    const echo = (n: number) => lead[(i + length - delay * n) % length]
    const l = center[i] + lead[i] + left[i] + right[i] * 0.23 + spread * (echo(1) + 0.39 * echo(3))
    const r = center[i] + lead[i] + right[i] + left[i] * 0.23 + spread * (echo(2) + 0.22 * echo(4))
    left[i] = l
    right[i] = r
    peak = Math.max(peak, Math.abs(l), Math.abs(r))
  }
  if (!Number.isFinite(peak) || peak < 0.001) throw Error('Invalid stereo mix')
  for (let i = 0; i < length; i++) {
    left[i] *= 0.36 / peak
    right[i] *= 0.36 / peak
  }
  return [left, right]
}
