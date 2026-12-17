import {
  beatPattern,
  chordsPattern,
  effects,
  styles,
  motions,
  melodyPattern,
  notesPattern,
  timbres,
  voices,
} from '../shared/audio.ts'
import type { AudioPlan, Music } from '../shared/audio.ts'

import { preset, chooseStyle } from '../shared/scores.ts'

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
  version: { type: 'integer', enum: [2] },
  bgm: {
    anyOf: [
      object({
        style: { type: 'string', enum: styles },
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
      motion: { type: 'string', enum: motions },
      name: { type: 'string', enum: effects },
      voice: { type: 'string', enum: timbres },
      notes: sequence(notesPattern),
      stepMs: { type: 'integer', minimum: 30, maximum: 150 },
    }),
  },
})

export const audioInstructions = [
  'Compose original music and effects in audio version 2. Fit the idea and tempo. Treat previous.audio as part of the existing game and preserve it unless the requested edit involves sound. For silence use bgm:null and sfx:[].',
  'Pick a style suited to the setting. Ambient uses drifting pads, synthwave uses arpeggios and pulsing bass, bossa uses syncopated guitar, orchestral uses strings and low drums, arcade uses short chip patterns and aquatic uses floating keys. Vary lead, harmony, beat and phrasing between games. For a v1 edit add style and motion fields.',
  'Design distinct materials, envelopes and motions for each event. Examples: bubble for a watery pickup rising, short click at focus for controls, spring bounce, impact approaching, whoosh passing overhead (one D4, 140ms), laser sweep, shimmer orbit on a win, low rumble receding on loss. A focus cue stays near the event location. Use api.sfx("collect",item.x,item.y) when the event has a canvas position. Prefer short focused cues for repeated events. Let music and effects occupy different timbres and registers.',
  'The host automatically loops bgm during play. Each chord is one 4/4 bar, e.g. Dm Bb F C. Compose 4 or 8 bars. Melody is a space-separated series of eighth notes, eight tokens per bar, e.g. D5 - F5 A5 . F5 E5 -. Dot rests, hyphen sustains. Use contrasting phrases and resolve back into the opening. Beat is a 16-character drum pattern repeated per bar, k kick, s snare, h hat, . rest.',
  'Define each sfx name once. Sound effects have a short sequence of pitched notes, e.g. D5 F5 A5. Trigger them with api.sfx("collect") etc only on a matching action, never continuously. The host handles win and lose cues on api.end. Never call those two yourself. No audio files, copied melodies, external assets or audio APIs.',
].join('\n')

export const exampleAudio = preset('aquatic')

export function templateAudio(
  idea: string,
  previous?: AudioPlan,
  template?: string,
): AudioPlan | undefined {
  const bgm = /BGM|音楽|曲|サウンド|music|アンビエント|オーケストラ|ボサノ|シンセウェーブ|8.?bit/i.test(
    idea,
  )
  const fx = /効果音|サウンド|空間音響|立体音響|\b(?:SE|SFX)\b|sound effects?/i.test(idea)
  const noMusic =
    /(?:BGM|音楽|曲)\s*(?:を|は|だけ|だけを|だけは)?\s*(?:なし|消す|消して|オフ|止めて|いらない)|\b(?:no|without|remove) (?:background )?(?:music|bgm)\b/i.test(
      idea,
    )
  const noEffects =
    /(?:効果音|SE|SFX)\s*(?:を|は|だけ|だけを|だけは)?\s*(?:なし|消す|消して|オフ|止めて|いらない)|\b(?:no|without|remove) (?:sound effects?|sfx)\b/i.test(
      idea,
    )
  if (!bgm && !fx) return previous
  const style = chooseStyle(idea, template, previous?.bgm?.style)
  const base = preset(style)
  const prior =
    previous?.bgm && (!bgm || previous.bgm.style === style)
      ? { ...previous.bgm, style: previous.bgm.style ?? style }
      : base.bgm!
  const music: Music = {
    ...prior,
    bpm: !bgm
      ? prior.bpm
      : /ゆっくり|遅[くい]|落ち着|slow/i.test(idea)
        ? 82
        : /速[くい]|にぎやか|fast/i.test(idea)
          ? 142
          : prior.bpm,
    voice: !bgm
      ? prior.voice
      : /ベル|bell/i.test(idea)
        ? 'bell'
        : /チップ|ピコピコ|chip/i.test(idea)
          ? 'chip'
          : /フルート|笛|flute/i.test(idea)
            ? 'flute'
            : prior.voice,
  }
  return {
    version: 2,
    bgm: noMusic || (!bgm && !previous?.bgm) ? null : music,
    sfx: noEffects
      ? []
      : fx
        ? base.sfx
        : (previous?.sfx ?? []).map((cue) => (cue.motion ? cue : { ...cue, motion: 'focus' as const })),
  }
}
