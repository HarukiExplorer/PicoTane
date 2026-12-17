// PicoTane audio v1 and v2. Keep this data-only contract identical in both repositories:
// PicoTane/shared/audio.ts and PicoTane-Games/.github/audio.ts. No runtime dependencies.
const classic = ['bell', 'pluck', 'flute', 'chip'] as const
export const voices = [...classic, 'keys', 'glass', 'strings', 'marimba', 'saw', 'square'] as const
export const styles = ['ambient', 'synthwave', 'bossa', 'orchestral', 'arcade', 'aquatic'] as const
export const motions = ['focus', 'sweep', 'rise', 'fall', 'orbit', 'approach', 'pass', 'recede'] as const
export type Style = (typeof styles)[number]
export type Motion = (typeof motions)[number]
export const effects = ['action', 'jump', 'collect', 'hit', 'shoot', 'bounce', 'win', 'lose'] as const
export const timbres = [
  ...voices,
  'noise',
  'bubble',
  'impact',
  'whoosh',
  'laser',
  'shimmer',
  'spring',
  'rumble',
  'click',
] as const
export type Cue = (typeof effects)[number]
export type Voice = (typeof timbres)[number]
export interface Music {
  bpm: number
  voice: (typeof voices)[number]
  style?: Style
  chords: string
  melody: string
  beat: string
}
export interface Effect {
  name: Cue
  motion?: Motion
  voice: Voice
  notes: string
  stepMs: number
}
export interface AudioPlan {
  version: 1 | 2
  bgm: Music | null
  sfx: Effect[]
}

const note = '[A-G][#b]?[2-6]'
const chord = '[A-G][#b]?m?'
const sequence = (item: string, n: number) => new RegExp('^' + item + '( ' + item + '){0,' + (n - 1) + '}$')
export const chordsPattern = sequence(chord, 8)
export const melodyPattern = sequence('(' + note + '|[.-])', 64)
export const beatPattern = /^[ksh.]{16}$/
export const notesPattern = sequence(note, 6)

function fields(value: unknown, names: string[]): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).length === names.length &&
    names.every((name) => Object.hasOwn(value, name))
  )
}
function numberIn(n: unknown, min: number, max: number) {
  return typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max
}
function choice(list: readonly string[], value: unknown) {
  return typeof value === 'string' && list.includes(value)
}
function matches(value: unknown, re: RegExp) {
  return typeof value === 'string' && value.length < 256 && re.test(value)
}
export function isCue(value: unknown): value is Cue {
  return choice(effects, value)
}
export function isAudioPlan(value: unknown): value is AudioPlan {
  if (!fields(value, ['version', 'bgm', 'sfx']) || (value.version !== 1 && value.version !== 2))
    return false
  const spatial = value.version === 2
  const { bgm, sfx } = value
  if (
    bgm !== null &&
    !(
      fields(bgm, ['bpm', 'voice', 'chords', 'melody', 'beat', ...(spatial ? ['style'] : [])]) &&
      (!spatial || choice(styles, bgm.style)) &&
      numberIn(bgm.bpm, 64, 180) &&
      choice(spatial ? voices : classic, bgm.voice) &&
      matches(bgm.chords, chordsPattern) &&
      matches(bgm.melody, melodyPattern) &&
      matches(bgm.beat, beatPattern)
    )
  )
    return false
  if (!Array.isArray(sfx) || sfx.length > effects.length) return false
  const used = new Set<Cue>()
  for (const fx of sfx) {
    if (
      !fields(fx, ['name', 'voice', 'notes', 'stepMs', ...(spatial ? ['motion'] : [])]) ||
      (spatial && !choice(motions, fx.motion)) ||
      !isCue(fx.name) ||
      used.has(fx.name) ||
      !choice(spatial ? timbres : [...classic, 'noise'], fx.voice) ||
      !matches(fx.notes, notesPattern) ||
      !numberIn(fx.stepMs, 30, 150)
    )
      return false
    used.add(fx.name)
  }
  return true
}
