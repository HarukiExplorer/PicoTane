import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { sampleRate } from '../shared/synth.ts'
import { metaSchema } from '../shared/validation.ts'
import { exampleAudio } from './audio-plan.ts'
import { checkAudio } from './audio-check.ts'

function wav(samples: Float32Array) {
  const bytes = samples.length * 2
  const out = Buffer.alloc(44 + bytes)
  out.write('RIFF')
  out.writeUInt32LE(bytes + 36, 4)
  out.write('WAVEfmt ', 8)
  out.writeUInt32LE(16, 16)
  out.writeUInt16LE(1, 20)
  out.writeUInt16LE(1, 22)
  out.writeUInt32LE(sampleRate, 24)
  out.writeUInt32LE(sampleRate * 2, 28)
  out.writeUInt16LE(2, 32)
  out.writeUInt16LE(16, 34)
  out.write('data', 36)
  out.writeUInt32LE(bytes, 40)
  samples.forEach((v, i) => out.writeInt16LE(Math.round(32767 * v), 44 + i * 2))
  return out
}
const file = process.argv[2]
const plan = file ? metaSchema.parse(JSON.parse(await readFile(file, 'utf8'))).audio : exampleAudio
if (!plan) throw Error('No audio plan on this game')
const { bank, report } = checkAudio(plan)
console.log(report)
const dir = join('.tmp', 'audio')
await mkdir(dir, { recursive: true })
async function save(name: string, data: Float32Array) {
  const path = join(dir, name + '.wav')
  await writeFile(path, wav(data))
  console.log(path)
}
if (bank.music) await save('bgm', bank.music)
const effects = Object.entries(bank.effects)
for (const [name, pcm] of effects) await save(name, pcm)
if (bank.music || effects.length) {
  const interval = Math.round(sampleRate * 1.5)
  const length = Math.max(bank.music?.length ?? 0, (effects.length + 1) * interval)
  const mix = new Float32Array(length)
  if (bank.music) {
    const loop = bank.music
    for (let i = 0; i < length; i++) mix[i] = loop[i % loop.length] * 0.55
  }
  effects.forEach(([, clip], index) =>
    clip.forEach((v, i) => {
      mix[(index + 1) * interval + i] += v * 0.38 * 0.9
    }),
  )
  for (let i = 0; i < 2400; i++) {
    mix[i] *= i / 2400
    mix[length - 1 - i] *= i / 2400
  }
  await save('preview', mix)
}
