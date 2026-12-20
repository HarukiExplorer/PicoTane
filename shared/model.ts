import type { AudioPlan } from './audio.ts'

export const genres = {
  action: 'アクション',
  puzzle: 'パズル',
  arcade: 'アーケード',
  race: 'レース',
  rhythm: 'リズム',
  casual: 'カジュアル',
} as const
export type Genre = keyof typeof genres

export const maxIdea = 500
export const maxName = 20
export const maxCodeBytes = 48 * 1024
export const gameHeader = /^\s*function\s+createGame\s*\(/
export const maxCoverBytes = 192 * 1024
export const gameIdPattern = /^[a-z0-9](?:[a-z0-9-]{1,46})[a-z0-9]$/
export const projectPattern = /^[a-f0-9]{24}$/
export const shaPattern = /^[a-f0-9]{40}$/
export const gamesRepo = 'HarukiExplorer/PicoTane-Games'
export const gamesRepoId = '1499551678'
export const platformRepo = 'HarukiExplorer/PicoTane'
export const branchFor = (id: string) => 'games/' + id

export interface Author {
  name: string
  avatar: number
}
export interface GameMeta {
  title: string
  genre: Genre
  description: string
  controls: string
  audio?: AudioPlan
  author: Author
  createdAt: string
}
export interface Listing extends GameMeta {
  id: string
  cover: string
  source: string
  revision: string
}
export interface Preview extends Listing {
  pr?: number
  latest?: string
}
export interface PreviewPage {
  games: Preview[]
  skipped: number
  more: boolean
}

export const activeSteps = ['queued', 'coding', 'testing', 'saving'] as const
export type ActiveStep = (typeof activeSteps)[number]
export type ProjectState = ActiveStep | 'review' | 'merged' | 'published' | 'closed' | 'failed'
export const isActive = (status: ProjectState): status is ActiveStep =>
  activeSteps.some((step) => step === status)

export interface Version {
  sha: string
  meta: GameMeta
  savedAt: string
}
export interface Project {
  id: string
  status: ProjectState
  owner: boolean
  versions: Version[]
  createdAt: string
  updatedAt: string
  pr?: number
  run?: string
  retrySave?: boolean
  error?: string
  idea?: string
}
export interface SiteConfig {
  mode: 'live' | 'local' | 'read-only'
  engine: 'ai' | 'template'
}

export function randomId() {
  return crypto.randomUUID().replaceAll('-', '').slice(0, 24)
}
export function previewPath(id: string, sha: string) {
  if (!projectPattern.test(id) || !shaPattern.test(sha)) throw new Error('Invalid preview')
  return '/preview/' + id + '/' + sha
}
