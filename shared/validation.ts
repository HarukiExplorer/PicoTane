import { parse } from 'acorn'
import { z } from 'zod'
import { isAudioPlan, type AudioPlan } from './audio.ts'
import { gameHeader, genres, maxCodeBytes, maxIdea, maxName, projectPattern, shaPattern } from './model.ts'

const line = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\p{Cc}\p{Cf}]+$/u)

export const authorSchema = z.strictObject({
  name: line(maxName),
  avatar: z.int().min(0).max(7),
})
export const detailsSchema = z.strictObject({
  title: line(40),
  genre: z.enum(Object.keys(genres) as [keyof typeof genres, ...(keyof typeof genres)[]]),
  description: line(180),
  controls: line(120),
  audio: z.custom<AudioPlan>(isAudioPlan).optional(),
})
export const metaSchema = detailsSchema.extend({
  author: authorSchema,
  createdAt: z.iso.datetime(),
})
export function serializeMeta(value: unknown) {
  const meta = metaSchema.parse(value)
  const text = JSON.stringify(meta, null, 2) + '\n'
  if (new TextEncoder().encode(text).length > 4096) throw new Error('Game metadata exceeds 4 KiB')
  return text
}
export const ideaSchema = z.string().trim().min(1).max(maxIdea)
export const submissionSchema = z.strictObject({
  id: z.string().regex(projectPattern),
  idea: ideaSchema,
  author: authorSchema,
})
export const revisionSchema = z.strictObject({
  idea: ideaSchema,
  base: z.string().regex(shaPattern).nullable(),
})

// Parse only. Never evaluate a submitted game in a Worker request, build script or Node process.
export function validateCode(source: string, options: { stripPreamble?: boolean } = {}): string {
  if (!source.trim() || new TextEncoder().encode(source).length > maxCodeBytes) {
    throw new Error('Invalid game size')
  }
  const program = parse(source, { ecmaVersion: 2023, sourceType: 'script' })
  const fn = program.body[0]
  if (
    program.body.length !== 1 ||
    fn?.type !== 'FunctionDeclaration' ||
    fn.id?.name !== 'createGame' ||
    fn.params.length !== 1 ||
    fn.async ||
    fn.generator
  ) {
    throw new Error('Expected a single function createGame(api)')
  }
  // Only discard comments after parsing the entire response as a single declaration.
  const programText = options.stripPreamble ? source.slice(fn.start) : source
  if (!gameHeader.test(programText)) throw new Error('Expected the player entry point first')
  return programText
}
