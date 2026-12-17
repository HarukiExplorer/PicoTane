import type { AudioPlan, Cue, Effect, Music, Style } from './audio.ts'

// Original eight-bar sketches. The accompaniment, time feel and instrumentation
// change along with the notes. Revisions keep the score unless sound is requested.
const scores: Record<Style, Omit<Music, 'style'>> = {
  ambient: {
    bpm: 78,
    voice: 'glass',
    chords: 'Em C G D Am Em C D',
    beat: '................',
    melody: [
      'B4 - - . E5 - - .',
      'G5 - - - . E5 - .',
      'D5 - B4 - - - . .',
      'A4 - . D5 F#5 - - .',
      'E5 - - C5 . A4 - .',
      'G4 - - . B4 - E5 -',
      'G5 - - . E5 - D5 .',
      'A4 - D5 - - - . .',
    ].join(' '),
  },
  synthwave: {
    bpm: 124,
    voice: 'saw',
    chords: 'F#m D A E F#m D Bm C#',
    beat: 'k.h.s.hkk.h.s.hh',
    melody: [
      '. C#5 - . A4 C#5 E5 -',
      'F#5 . E5 - D5 . A4 .',
      '. C#5 . E5 - C#5 . A4',
      'B4 - . G#4 . B4 E5 .',
      'F#5 . C#5 . A4 - E5 .',
      'D5 F#5 . A5 - F#5 D5 .',
      'B4 - . D5 F#5 . D5 B4',
      'G#4 . C#5 - . G#5 E#5 .',
    ].join(' '),
  },
  bossa: {
    bpm: 101,
    voice: 'marimba',
    chords: 'C Am Dm G Em Am Dm G',
    beat: 'k.h.s.kh..hks.h.',
    melody: [
      '. E5 G5 . A5 - G5 E5',
      '. C5 - . A4 . C5 E5',
      'F5 . D5 A4 - D5 . F5',
      '. B4 D5 . E5 D5 B4 .',
      'G4 B4 . D5 E5 - B4 .',
      'C5 . E5 G5 . E5 C5 .',
      'A4 . D5 - . F5 E5 D5',
      'B4 . G4 D5 - B4 C5 .',
    ].join(' '),
  },
  orchestral: {
    bpm: 92,
    voice: 'strings',
    chords: 'Dm Bb F C Gm Dm Bb A',
    beat: 'k.....k.k...s.k.',
    melody: [
      'D4 - A4 - D5 - - C5',
      'Bb4 - D5 - F5 - D5 -',
      'A4 - - C5 F5 - G5 A5',
      'G5 - - - E5 - C5 -',
      'D5 - G5 - Bb5 - A5 G5',
      'F5 - - D5 A4 - D5 -',
      'Bb4 D5 F5 - D5 - Bb4 -',
      'C#5 - A4 - E5 - C#5 -',
    ].join(' '),
  },
  arcade: {
    bpm: 158,
    voice: 'square',
    chords: 'G Em C D G Bm C D',
    beat: 'kh.hs.hhk.hkshh.',
    melody: [
      'G5 . D5 B4 D5 . G5 A5',
      'B5 G5 . E5 B4 . E5 .',
      'C5 E5 G5 . E5 C5 . G4',
      'A4 D5 . F#5 A5 - D5 .',
      'B4 D5 G5 . A5 B5 A5 .',
      'F#5 . D5 F#5 B5 . D5 .',
      'E5 . G5 A5 G5 . C5 E5',
      'F#5 D5 . A4 D5 F#5 . D5',
    ].join(' '),
  },
  aquatic: {
    bpm: 108,
    voice: 'keys',
    chords: 'D A Bm G D Em G A',
    beat: 'k.h.s.h.k..hs.h.',
    melody: [
      'F#5 - A5 . E5 D5 - .',
      'C#5 E5 . A4 B4 - E5 .',
      'D5 - F#5 A5 B5 - A5 F#5',
      'G5 - D5 . B4 A4 B4 .',
      'A4 D5 F#5 . A5 - F#5 E5',
      'G5 E5 B4 - D5 . E5 G5',
      'B5 - A5 G5 F#5 D5 B4 -',
      'C#5 E5 A5 - E5 . C#5 E5',
    ].join(' '),
  },
}
type CueDesign = [Effect['voice'], string, number, NonNullable<Effect['motion']>]
const pickups: Record<Style, CueDesign> = {
  aquatic: ['bubble', 'D5 A5 D6', 78, 'rise'],
  arcade: ['square', 'G5 B5 D6 G6', 47, 'sweep'],
  ambient: ['shimmer', 'B4 E5 G5 B5', 88, 'orbit'],
  bossa: ['marimba', 'G4 C5 E5 G5', 58, 'rise'],
  synthwave: ['laser', 'A5 C#6', 83, 'sweep'],
  orchestral: ['glass', 'D5 A5 D6', 85, 'rise'],
}
const victories: Record<Style, CueDesign> = {
  aquatic: ['shimmer', 'D5 F#5 A5 D6 E6 F#6', 128, 'orbit'],
  arcade: ['chip', 'G4 D5 G5 B5 D6 G6', 82, 'orbit'],
  ambient: ['glass', 'E4 B4 E5 G5 B5 E6', 145, 'rise'],
  bossa: ['keys', 'E4 G4 C5 E5 G5 C6', 116, 'sweep'],
  synthwave: ['saw', 'F#4 A4 C#5 F#5 A5 C#6', 95, 'rise'],
  orchestral: ['strings', 'D4 A4 D5 F5 A5 D6', 146, 'orbit'],
}
// Each palette also has its own gestures for the short, often repeated actions.
// Keep tails shorter for UI sounds and let larger events move through the room.
const gestures: Record<Style, Record<Exclude<Cue, 'collect' | 'win'>, CueDesign>> = {
  aquatic: {
    hit: ['impact', 'D3', 69, 'approach'],
    jump: ['whoosh', 'D4', 145, 'pass'],
    shoot: ['laser', 'C6 G5', 102, 'sweep'],
    bounce: ['spring', 'A3 D4', 97, 'rise'],
    action: ['click', 'A5', 48, 'focus'],
    lose: ['rumble', 'A2 D2', 134, 'recede'],
  },
  synthwave: {
    hit: ['impact', 'G2 D3', 66, 'approach'],
    jump: ['whoosh', 'G5', 132, 'pass'],
    shoot: ['shimmer', 'C#5 F#5', 76, 'sweep'],
    bounce: ['saw', 'F#3 C#4 F#4', 60, 'rise'],
    action: ['click', 'C#6 F#5', 32, 'focus'],
    lose: ['laser', 'C#5 B4 A4 F#4 C#4', 117, 'fall'],
  },
  ambient: {
    hit: ['rumble', 'E2', 125, 'approach'],
    jump: ['whoosh', 'B3 E4', 150, 'pass'],
    shoot: ['glass', 'B5 E6', 125, 'sweep'],
    bounce: ['bubble', 'E4 B4', 131, 'rise'],
    action: ['pluck', 'B5', 55, 'focus'],
    lose: ['flute', 'E5 D5 A4 G4 E4', 149, 'recede'],
  },
  arcade: {
    hit: ['noise', 'E4 B3 A2', 48, 'approach'],
    jump: ['spring', 'G4 D5 G5', 65, 'pass'],
    shoot: ['laser', 'B6 E5 G4', 57, 'sweep'],
    bounce: ['square', 'D4 G4', 75, 'rise'],
    action: ['chip', 'G5', 37, 'focus'],
    lose: ['square', 'D5 B4 A4 G4 D4 G3', 123, 'fall'],
  },
  bossa: {
    hit: ['noise', 'C3 G2', 74, 'approach'],
    jump: ['flute', 'G4 C5 E5 G5', 94, 'pass'],
    shoot: ['pluck', 'G5 D5', 84, 'sweep'],
    bounce: ['spring', 'G3', 103, 'rise'],
    action: ['marimba', 'C5', 52, 'focus'],
    lose: ['pluck', 'E5 C5 G4 Eb4 C4', 140, 'fall'],
  },
  orchestral: {
    hit: ['impact', 'D2 F2 A2', 83, 'approach'],
    jump: ['whoosh', 'A3', 150, 'pass'],
    shoot: ['noise', 'D4 A4 D5', 73, 'sweep'],
    bounce: ['pluck', 'D4 A4 D5', 96, 'rise'],
    action: ['keys', 'A4 D5', 48, 'focus'],
    lose: ['strings', 'D4 C4 Bb3 G3 A3 D3', 148, 'recede'],
  },
}
export function preset(style: Style): AudioPlan {
  const cue = (name: Cue, [voice, notes, stepMs, motion]: CueDesign): Effect => ({
    name,
    voice,
    notes,
    stepMs,
    motion,
  })
  const pack = gestures[style]
  return {
    version: 2,
    bgm: { style, ...scores[style] },
    sfx: [
      cue('collect', pickups[style]),
      cue('hit', pack.hit),
      cue('jump', pack.jump),
      cue('shoot', pack.shoot),
      cue('bounce', pack.bounce),
      cue('action', pack.action),
      cue('win', victories[style]),
      cue('lose', pack.lose),
    ],
  }
}
// The original templates use short oscillator tones. When a listener opts in to
// an arrangement, map their known frequencies to the same gestures as new drafts.
export const toneCues: Record<string, Record<number, Cue>> = {
  'sky-cat': { 570: 'jump', 830: 'bounce' },
  'forest-glide': { 440: 'jump' },
  'ocean-memory': { 521: 'action' },
  'beat-bunny': { 220: 'action', 146: 'action' },
}
export function remixTones(id: string, events: unknown) {
  if (!Array.isArray(events)) return []
  const selected = new Set<Cue>()
  for (const event of events.slice(0, 4)) {
    if (!Array.isArray(event) || !Number.isFinite(event[0])) continue
    const hz = event[0]
    selected.add(toneCues[id]?.[hz] ?? (hz < 300 ? 'hit' : 'collect'))
  }
  return [...selected]
}
const themes: Record<string, Style> = {
  'star-diver': 'ambient',
  'neon-drive': 'synthwave',
  'berry-basket': 'bossa',
  'forest-glide': 'orchestral',
  'sky-cat': 'arcade',
  'beat-bunny': 'arcade',
  'jelly-pop': 'aquatic',
  'ocean-memory': 'aquatic',
}
export const styleNames: Record<Style, string> = {
  ambient: 'アンビエント',
  synthwave: 'シンセウェーブ',
  bossa: 'ボサノバ',
  orchestral: 'オーケストラ',
  arcade: '8ビット',
  aquatic: 'アクア',
}
export function chooseStyle(idea: string, template?: string, prior?: Style): Style {
  const explicit = Object.entries(styleNames).find(([, name]) => idea.includes('BGMは' + name))
  if (explicit) return explicit[0] as Style
  const requested: [Style, RegExp][] = [
    ['synthwave', /シンセ|ネオン|サイバー|テクノ|電子音|synth|cyber|techno/i],
    ['bossa', /木琴|マリンバ|ボサノ[バヴ]|南国|ジャズ|bossa|jazz|marimba/i],
    ['ambient', /アンビエント|幻想|宇宙|静寂|ambient|cosmic/i],
    ['orchestral', /オーケストラ|壮大|弦楽|映画|シネマ|orchestr|cinematic/i],
    ['arcade', /レトロ|ファミコン|チップ|ピコピコ|8ビット|8.?bit|chip|retro/i],
    ['aquatic', /水中|水滴|泡|アクア|aquatic|bubble/i],
  ]
  return requested.find(([, re]) => re.test(idea))?.[0] ?? prior ?? themes[template ?? ''] ?? 'aquatic'
}
