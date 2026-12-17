import {
  beatPattern,
  chordsPattern,
  effects,
  melodyPattern,
  notesPattern,
  timbres,
  voices,
} from '../shared/audio.ts'
import type { AudioPlan, Effect, Music } from '../shared/audio.ts'

const object = (properties: Record<string, unknown>) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
})
const sequence = (pattern: RegExp) => ({ type: 'string', pattern: pattern.source })

// The score is returned with the game in one structured response. Generated
// JavaScript can request named one-shots but cannot configure the audio graph.
export const audioFormat = object({
  version: { type: 'integer', enum: [1] },
  bgm: {
    anyOf: [
      object({
        bpm: { type: 'integer', minimum: 64, maximum: 180 },
        voice: { type: 'string', enum: voices },
        chords: sequence(chordsPattern),
        melody: sequence(melodyPattern),
        beat: sequence(beatPattern),
      }),
      { type: 'null' },
    ],
  },
  sfx: {
    type: 'array',
    maxItems: effects.length,
    items: object({
      name: { type: 'string', enum: effects },
      voice: { type: 'string', enum: timbres },
      notes: sequence(notesPattern),
      stepMs: { type: 'integer', minimum: 30, maximum: 150 },
    }),
  },
})

export const audioInstructions = [
  'Compose original music and effects in audio version 1. Fit the idea and tempo. Treat previous.audio as part of the existing game and preserve it unless the requested edit involves sound. For silence use bgm:null and sfx:[].',
  'The host automatically loops bgm during play. Each chord is one 4/4 bar, e.g. Dm Bb F C. Compose 4 or 8 bars. Melody is a space-separated series of eighth notes, eight tokens per bar, e.g. D5 - F5 A5 . F5 E5 -. Dot rests, hyphen sustains. Use contrasting phrases and resolve back into the opening. Beat is a 16-character drum pattern repeated per bar, k kick, s snare, h hat, . rest.',
  'Define each sfx name once. Sound effects have a short sequence of pitched notes, e.g. D5 F5 A5. Trigger them with api.sfx("collect") etc only on a matching action, never continuously. The host handles win and lose cues on api.end. Never call those two yourself. No audio files, copied melodies, external assets or audio APIs.',
].join('\n')

// An original eight-bar loop for local templates, audio previews and tests.
const evening: Music = {
  bpm: 108,
  voice: 'bell',
  chords: 'D A Bm G D Em G A',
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
  beat: 'k.h.s.h.k..hs.h.',
}
const cues: Effect[] = [
  { name: 'collect', voice: 'bell', notes: 'A5 D6 F#6', stepMs: 55 },
  { name: 'hit', voice: 'noise', notes: 'D3 A2', stepMs: 64 },
  { name: 'win', voice: 'pluck', notes: 'D5 F#5 A5 D6 E6 F#6', stepMs: 110 },
  { name: 'lose', voice: 'flute', notes: 'A4 F#4 E4 D4', stepMs: 145 },
]
export const exampleAudio: AudioPlan = { version: 1, bgm: evening, sfx: cues }

export function templateAudio(idea: string, previous?: AudioPlan): AudioPlan | undefined {
  const bgm = /BGM|音楽|曲|サウンド|music/i.test(idea)
  const fx = /効果音|サウンド|\b(?:SE|SFX)\b|sound effects?/i.test(idea)
  const noMusic =
    /(?:BGM|音楽|曲)\s*(?:を|は|だけ|だけを|だけは)?\s*(?:なし|消す|消して|オフ|止めて|いらない)|\b(?:no|without|remove) (?:background )?(?:music|bgm)\b/i.test(
      idea,
    )
  const noEffects =
    /(?:効果音|SE|SFX)\s*(?:を|は|だけ|だけを|だけは)?\s*(?:なし|消す|消して|オフ|止めて|いらない)|\b(?:no|without|remove) (?:sound effects?|sfx)\b/i.test(
      idea,
    )
  if (!bgm && !fx) return previous
  const prior = previous?.bgm ?? evening
  const music: Music = {
    ...prior,
    bpm: !bgm
      ? prior.bpm
      : /ゆっくり|遅[くい]|落ち着|slow/i.test(idea)
        ? 82
        : /速[くい]|にぎやか|fast/i.test(idea)
          ? 142
          : prior.bpm,
    voice: /チップ|ピコピコ|8bit|chip/i.test(idea)
      ? 'chip'
      : /フルート|笛|flute/i.test(idea)
        ? 'flute'
        : prior.voice,
  }
  return {
    version: 1,
    bgm: noMusic || (!bgm && !previous?.bgm) ? null : music,
    sfx: noEffects ? [] : fx ? cues : (previous?.sfx ?? []),
  }
}
