import { describe, expect, it, vi, afterEach } from 'vitest'
import { isAudioPlan, type AudioPlan, effects, voices, styles, timbres, motions } from '../shared/audio'
import { checkAudio, measure } from '../scripts/audio-check'
import { audioFormat, exampleAudio, templateAudio } from '../scripts/audio-plan'
import { renderAudio, sampleRate } from '../shared/synth'
import { serializeMeta } from '../shared/validation'
import { preset, remixTones, styleNames } from '../shared/scores'
import { develop } from '../scripts/develop'
import type { BuildRequest } from '../server/contract'

const music = exampleAudio.bgm!
const cue = exampleAudio.sfx[0]
const task: BuildRequest = {
  id: 'a'.repeat(24),
  task: 'b'.repeat(24),
  base: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  author: { name: 'テスト', avatar: 3 },
  engine: 'ai',
  idea: 'ベルのBGMと星を取る効果音',
}
const sample = {
  title: '星を集めよう',
  description: '星を集める',
  genre: 'arcade' as const,
  controls: 'タップ',
  audio: exampleAudio,
  code: 'function createGame(api) { return function tick(dt) { if (api.input.tap) api.sfx("collect") } }',
}
const reply = (value: unknown) =>
  Response.json({
    status: 'completed',
    output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(value) }] }],
  })
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('audio contract and sound generation', () => {
  it('renders a deterministic loop, all cue clips and a continuous seam', () => {
    const { bank, report } = checkAudio(exampleAudio)
    expect(report).toContain('8 effects (stereo)')
    expect(bank.music!.length).toBe(Math.round(((32 * 60) / music.bpm) * sampleRate))
    expect(measure(bank.music!, true).seam).toBeLessThan(0.04)
    expect(Object.keys(bank.effects)).toEqual(exampleAudio.sfx.map((fx) => fx.name))
    for (const pcm of Object.values(bank.effects)) {
      expect(measure(pcm).peak).toBeCloseTo(0.39)
      expect(pcm[0]).toBe(0)
      expect(pcm[pcm.length - 1]).toBe(0)
    }
    const b = renderAudio(exampleAudio)
    expect(Buffer.from(bank.music!.buffer).equals(Buffer.from(b.music!.buffer))).toBe(true)
    expect(Buffer.from(bank.effects.hit!.buffer).equals(Buffer.from(b.effects.hit!.buffer))).toBe(true)
  })
  it('bounds render duration and metadata for the largest allowed score', () => {
    const audio: AudioPlan = {
      version: 2,
      bgm: {
        ...music,
        bpm: 64,
        melody: Array(64).fill('C#6').join(' '),
        chords: Array(8).fill('Bbm').join(' '),
      },
      sfx: effects.map((name) => ({ ...cue, name, stepMs: 150, notes: 'D#6 F#5 D#5 F#4 D#3 A#2' })),
    }
    const { bank } = checkAudio(audio)
    expect(bank.music?.length).toBe(30 * sampleRate)
    expect(bank.effects.win!.length).toBeLessThan(1.2 * sampleRate)
    const meta = serializeMeta({
      audio,
      title: '空'.repeat(40),
      description: '空'.repeat(180),
      controls: '空'.repeat(120),
      genre: 'puzzle',
      author: { name: '空'.repeat(20), avatar: 7 },
      createdAt: task.createdAt,
    })
    expect(Buffer.byteLength(meta)).toBeLessThanOrEqual(4096)
  })
  it('supports independent buses and pitched voices', () => {
    for (const voice of voices) {
      const plan = { ...exampleAudio, sfx: [], bgm: { ...music, chords: 'Am', melody: 'A4 - . E5', voice } }
      expect(checkAudio(plan).bank.music?.length).toBeGreaterThan(sampleRate)
    }
    expect(checkAudio({ ...exampleAudio, bgm: null }).bank.music).toBeNull()
    expect(checkAudio({ version: 1, bgm: null, sfx: [] }).bank.effects).toEqual({})
  })
  it('provides six distinct stereo arrangements with independent channels and stable seams', () => {
    const melodies = new Set<string>()
    const clips = new Set<string>()
    for (const style of styles) {
      const score = preset(style)
      expect(
        templateAudio(
          '星を集める宇宙ゲーム。BGMは' + styleNames[style] + '。動きのある立体効果音をつけて。',
        ),
      ).toEqual(score)
      melodies.add(score.bgm!.melody)
      const { bank } = checkAudio(score)
      expect(bank.right?.length).toBe(bank.music?.length)
      for (const pcm of Object.values(bank.effects)) {
        const fingerprint = Array.from({ length: 55 }, (_, i) =>
          pcm[Math.floor(((i + 1) * pcm.length) / 56)].toFixed(5),
        )
        clips.add(fingerprint.join())
      }
      let energy = 0
      for (let i = 0; i < bank.music!.length; i++) energy += (bank.right![i] - bank.music![i]) ** 2
      expect(Math.sqrt(energy / bank.right!.length)).toBeGreaterThan(0.007)
      expect(measure(bank.right!, true).seam).toBeLessThan(0.05)
    }
    expect(melodies.size).toBe(6)
    expect(clips.size).toBe(48)
  })
  it('uses known template gestures and collapses simultaneous chord tones into one event', () => {
    expect(
      remixTones('sky-cat', [
        [570, 0.1],
        [830, 0.1],
        [780, 0.1],
      ]),
    ).toEqual(['jump', 'bounce', 'collect'])
    expect(
      remixTones('clock', [
        [784, 0.1],
        [1174, 0.1],
        [164, 0.1],
      ]),
    ).toEqual(['collect', 'hit'])
    expect(remixTones('beat-bunny', [[146, 0.06]])).toEqual(['action'])
  })
  it('retains v1 playback and limits every v2 sound design', () => {
    const classic: AudioPlan = {
      version: 1,
      bgm: { voice: 'bell', bpm: 108, chords: 'D A', melody: 'D5 - E5 -', beat: '................' },
      sfx: [{ name: 'hit', voice: 'noise', notes: 'D3', stepMs: 84 }],
    }
    const mono = checkAudio(classic)
    expect(mono.bank.right).toBeUndefined()
    expect(mono.bank.effects.hit).toBeDefined()
    const signatures = new Set<string>()
    for (const [i, voice] of timbres.entries()) {
      const fx = {
        ...cue,
        voice,
        motion: motions[i % motions.length],
        stepMs: 150,
        notes: 'D4 C5 F5 A5 E5 C6',
      }
      const pcm = checkAudio({ version: 2, bgm: null, sfx: [fx] }).bank.effects.collect!
      expect(measure(pcm).seconds).toBeLessThanOrEqual(1.2)
      signatures.add(pcm.slice(100, 109).join())
    }
    expect(signatures.size).toBe(timbres.length)
    expect(isAudioPlan({ ...exampleAudio, version: 1 })).toBe(false)
    expect(isAudioPlan({ ...classic, version: 2 })).toBe(false)
    expect(isAudioPlan({ ...exampleAudio, sfx: [{ ...cue, motion: 'url' }] })).toBe(false)
  })
  it('rejects untrusted fields, invalid voices, overflow, duplicate cues, clipping and silent renders', () => {
    for (const item of [
      { ...exampleAudio, version: 0 },
      { ...exampleAudio, stream: 'https://invalid.example' },
      ...[
        { bpm: 63 },
        { bpm: 181 },
        { voice: 'custom' },
        { beat: 'k' },
        { chords: 'Do' },
        { melody: 'F8 G9' },
        { melody: 'C5 '.repeat(64) + 'A5' },
      ].map((patch) => ({ ...exampleAudio, bgm: { ...music, ...patch } })),
      ...[
        { notes: 'eval()' },
        { name: '__proto__' },
        { voice: 'audio/wav' },
        { stepMs: 0 },
        { stepMs: 151 },
      ].map((patch) => ({ ...exampleAudio, sfx: [{ ...cue, ...patch }] })),
      { ...exampleAudio, sfx: [cue, cue] },
    ]) {
      expect(isAudioPlan(item)).toBe(false)
      expect(() => renderAudio(item as AudioPlan)).toThrow()
    }
    for (const data of [[0, NaN], [0, 0], [0, 1], [], [-0.35, 0.35]])
      expect(() => measure(Float32Array.from(data), true)).toThrow()
  })
  it('composes and revises a score in the same model call as the code, rejecting malformed audio', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'test-only')
    vi.stubEnv('OPENAI_MODEL', '')
    const post = vi
      .fn()
      .mockResolvedValueOnce(reply(sample))
      .mockResolvedValueOnce(reply(sample))
      .mockResolvedValueOnce(reply({ ...sample, audio: { ...exampleAudio, sfx: [cue, cue] } }))
    vi.stubGlobal('fetch', post)
    const draft = await develop(task, vi.fn())
    expect(draft.meta.audio).toEqual(exampleAudio)
    expect(draft.code).toContain("api.sfx('collect')")
    const first = JSON.parse(post.mock.calls[0][1].body)
    expect(first.model).toBe('gpt-6.3-astra')
    expect(first.text.format.schema.required).toContain('audio')
    expect(first.text.format.schema.properties.audio).toEqual(audioFormat)
    await develop({ ...task, base: 'f'.repeat(40), idea: '難しくして' }, async () => draft)
    expect(JSON.parse(JSON.parse(post.mock.calls[1][1].body).input).previous.audio).toEqual(exampleAudio)
    await expect(develop(task, vi.fn())).rejects.toThrow()
    expect(post).toHaveBeenCalledTimes(3)
  })
  it('keeps the game and effects when the creator edits only the soundtrack', async () => {
    const { code, audio: _score, ...details } = sample
    const original = { code, meta: { ...details, author: task.author, createdAt: task.createdAt } }
    const request = {
      ...task,
      engine: 'template' as const,
      idea: '猫がジャンプするゲームに音楽と効果音を付けて',
    }
    const draft = await develop(request, async (id) => {
      expect(id).toBe('sky-cat')
      return original
    })
    const arcade = preset('arcade')
    expect(draft.meta.audio).toEqual(arcade)
    const edited = await develop(
      { ...request, base: '7'.repeat(40), idea: 'BGMだけを消す' },
      async (id, sha) => {
        if (sha) return draft
        expect(id).toBe('sky-cat')
        return original
      },
    )
    expect(edited.meta.audio).toEqual({ ...arcade, bgm: null })
    expect(edited.code).toBe(draft.code)
    const slower = await develop(
      { ...request, base: '7'.repeat(40), idea: 'BGMだけをゆっくり' },
      async (_, sha) => (sha ? draft : original),
    )
    expect(slower.meta.audio?.bgm?.bpm).toBe(82)
    expect(slower.code).toBe(draft.code)
  })
  it('keeps legacy templates unchanged and can revise music without losing effects', () => {
    expect(templateAudio('ゼリーのパズル')).toBeUndefined()
    expect(templateAudio('BGMと効果音')).toEqual(exampleAudio)
    expect(templateAudio('ゲームをもっと速く', exampleAudio)).toEqual(exampleAudio)
    expect(templateAudio('フルートのBGMにして', exampleAudio)?.bgm?.voice).toBe('flute')
    expect(templateAudio('BGMを消して', exampleAudio)).toEqual({ ...exampleAudio, bgm: null })
    expect(templateAudio('効果音なし', exampleAudio)).toEqual({ ...exampleAudio, sfx: [] })
    expect(templateAudio('BGMは消して', exampleAudio)).toEqual({ ...exampleAudio, bgm: null })
    expect(templateAudio('効果音だけをオフ', exampleAudio)).toEqual({ ...exampleAudio, sfx: [] })
    expect(templateAudio('Bell music and sound effects')?.bgm?.voice).toBe('bell')
    expect(templateAudio('Remove music', exampleAudio)).toEqual({ ...exampleAudio, bgm: null })
  })
})
