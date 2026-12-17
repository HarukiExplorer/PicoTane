import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { sampleRate } from '../shared/synth.ts'
import { styles } from '../shared/audio.ts'
import { metaSchema } from '../shared/validation.ts'
import { exampleAudio } from './audio-plan.ts'
import { checkAudio } from './audio-check.ts'
import { preset } from '../shared/scores.ts'
import { renderSpatial, type Stereo } from './spatial-preview.ts'

function wav([left, right]: Stereo) {
  if (left.length !== right.length) throw Error('Channel length mismatch')
  const bytes = left.length * 4
  const out = Buffer.alloc(44 + bytes)
  out.write('RIFF')
  out.writeUInt32LE(bytes + 36, 4)
  out.write('WAVEfmt ', 8)
  out.writeUInt32LE(16, 16)
  out.writeUInt16LE(1, 20)
  out.writeUInt16LE(2, 22)
  out.writeUInt32LE(sampleRate, 24)
  out.writeUInt32LE(sampleRate * 4, 28)
  out.writeUInt16LE(4, 32)
  out.writeUInt16LE(16, 34)
  out.write('data', 36)
  out.writeUInt32LE(bytes, 40)
  for (const [ch, channel] of [left, right].entries())
    channel.forEach((v, i) => {
      if (!Number.isFinite(v) || Math.abs(v) > 1) throw Error('Invalid stereo output')
      out.writeInt16LE(Math.round(32767 * v), 44 + 4 * i + ch * 2)
    })
  return out
}
const file = process.argv[2]
const plan = file ? metaSchema.parse(JSON.parse(await readFile(file, 'utf8'))).audio : exampleAudio
if (!plan) throw Error('No audio plan on this game')
const { bank, report } = checkAudio(plan)
console.log(report)
const dir = join('.tmp', 'audio')
await mkdir(dir, { recursive: true })
async function save(name: string, data: Stereo) {
  const path = join(dir, name + '.wav')
  await writeFile(path, wav(data))
  console.log(path)
}
function stereo(length: number): Stereo {
  return [new Float32Array(length), new Float32Array(length)]
}
if (bank.music) await save('bgm', [bank.music, bank.right ?? bank.music])
const effects = await renderSpatial(plan, bank)
for (const [name, pcm] of effects) await save(name, pcm)
if (effects.size) {
  const interval = sampleRate * 2
  const reel = stereo(interval * effects.size)
  const order = [...effects.keys()].sort((a, b) => Number(b === 'jump') - Number(a === 'jump'))
  console.log('Effects, every 2s', order.join(' / '))
  order.forEach((name, index) => {
    for (const [ch, channel] of effects.get(name)!.entries()) reel[ch].set(channel, index * interval)
  })
  await save('effects', reel)
}
if (bank.music || effects.size) {
  const interval = Math.round(sampleRate * 1.5)
  const length = Math.max(bank.music?.length ?? 0, (effects.size + 1) * interval + sampleRate)
  const mix = stereo(length)
  for (const ch of [0, 1]) {
    const loop = ch === 1 && bank.right ? bank.right : bank.music
    if (loop) for (let i = 0; i < length; i++) mix[ch][i] = loop[i % loop.length] * 0.55
    ;[...effects.values()].forEach((clip, index) =>
      clip[ch].forEach((v, i) => {
        mix[ch][(index + 1) * interval + i] += v * 0.38 * 0.9
      }),
    )
    for (let i = 0; i < 2400; i++) {
      mix[ch][i] *= i / 2400
      mix[ch][length - 1 - i] *= i / 2400
    }
  }
  await save('preview', mix)
}
if (!file) {
  const span = sampleRate * 6
  const reel = stereo(span * styles.length)
  console.log('Music, every 6s', styles.join(' / '))
  for (const [index, style] of styles.entries()) {
    const { bank: b } = checkAudio(preset(style))
    for (const [ch, channel] of [b.music!, b.right!].entries()) {
      for (let i = 0; i < span; i++)
        reel[ch][index * span + i] = channel[i] * Math.min(1, i / 2400, (span - 1 - i) / 9600)
    }
  }
  await save('styles', reel)
}
