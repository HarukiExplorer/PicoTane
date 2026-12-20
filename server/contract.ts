import type {
  Author,
  GameMeta,
  Listing,
  Preview,
  PreviewPage,
  Project,
  SiteConfig,
  Version,
} from '../shared/model.ts'
import { z } from 'zod'
import { projectPattern, shaPattern } from '../shared/model.ts'
import { authorSchema, ideaSchema } from '../shared/validation.ts'

export const requestSchema = z.strictObject({
  id: z.string().regex(projectPattern),
  task: z.string().regex(projectPattern),
  author: authorSchema,
  idea: ideaSchema,
  createdAt: z.iso.datetime(),
  base: z.string().regex(shaPattern).nullable(),
  engine: z.enum(['ai', 'template']),
})

export type BuildRequest = z.infer<typeof requestSchema>
export interface Draft {
  meta: GameMeta
  code: string
}
export interface RecordData extends Omit<Project, 'owner' | 'idea'> {
  ownerHash: string
  author: Author
  request: BuildRequest
  checkedAt?: number
}
export interface Progress {
  status: Project['status']
  version?: Version
  retrySave?: boolean
  pr?: number
  error?: string
}
export interface Store {
  load(id: string): Promise<RecordData | undefined>
  save(project: RecordData): Promise<void>
}
export interface Source {
  config: SiteConfig
  list(): Promise<Listing[]>
  preview(id: string, sha: string): Promise<Preview>
  previews?(page: number): Promise<PreviewPage>
  submit(task: BuildRequest): Promise<string>
  check(project: RecordData): Promise<Progress>
  retrySave?(project: RecordData): Promise<void>
  decide?(id: string, sha: string, action: 'approve' | 'close'): Promise<void>
  file?(id: string, sha: string, filename: 'game.js' | 'cover.webp'): Promise<Response>
}
export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
