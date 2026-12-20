import { projectPattern, randomId, shaPattern } from '../shared/model'
import type { Author, Listing, Preview, PreviewPage, Project, SiteConfig } from '../shared/model'

export function load<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem('picotane:' + key) ?? 'null') ?? fallback
  } catch {
    return fallback
  }
}
export function persist<T>(key: string, value: T) {
  try {
    localStorage.setItem('picotane:' + key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}
function session() {
  let id = load('device', '')
  if (!/^[0-9a-f]{64}$/.test(id)) {
    id = (crypto.randomUUID() + crypto.randomUUID()).replaceAll('-', '')
    if (!persist('device', id))
      throw new Error('制作履歴の保存にはブラウザのストレージを有効にしてください。')
  }
  return id
}
async function request<T>(url: string, payload?: unknown): Promise<T> {
  const response = await fetch('/api/' + url, {
    method: payload ? 'POST' : 'GET',
    headers: {
      ...(url.startsWith('projects') ? { Authorization: 'Bearer ' + session() } : {}),
      ...(payload ? { 'Content-Type': 'application/json' } : {}),
    },
    body: payload ? JSON.stringify(payload) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(45000),
  })
  if (!response.headers.get('Content-Type')?.includes('application/json'))
    throw new Error('サーバーと通信できません。')
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || '読み込めませんでした。')
  return data
}
export const api = {
  config: () => request<SiteConfig>('config'),
  catalog: () => request<Listing[]>('catalog'),
  preview: (id: string, sha: string) => request<Preview>('preview/' + id + '/' + sha),
  previews: (page: number) => request<PreviewPage>('previews?page=' + page),
  project: (id: string) => request<Project>('projects/' + id),
  create: (id: string, idea: string, author: Author) => request<Project>('projects', { id, idea, author }),
  revise: (id: string, idea: string, base: string | null) =>
    request<Project>('projects/' + id + '/revise', { base, idea }),
  retrySave: (id: string, run: string) => request<Project>('projects/' + id + '/retry-save', { run }),
  review: (id: string, sha: string, action: 'approve' | 'close') =>
    request<Project>('projects/' + id + '/review', { sha, action }),
}

export const newId = randomId
export function humanError(e: unknown) {
  if (e instanceof Error && e.name === 'Error') return e.message
  return '通信に失敗しました。少し待ってからもう一度お試しください。'
}
export function go(to: string, replace = false, state: { from: string } | null = null) {
  if (replace) history.replaceState(state, '', to)
  else history.pushState(state, '', to)
  window.dispatchEvent(new PopStateEvent('popstate'))
  window.scrollTo(0, 0)
}
export const defaultAuthor: Author = { name: 'ゲスト', avatar: 0 }
export function userGames(mode: string): string[] {
  return load<string[]>('created-' + mode, []).filter((id) => /^[a-f0-9]{24}$/.test(id))
}
export function remember(mode: string, id: string) {
  persist('created-' + mode, [id, ...userGames(mode).filter((i) => i !== id)])
}
export function recordPlay(id: string) {
  const history = load<Record<string, number>>('played', {})
  history[id] = Date.now()
  persist('played', history)
}

export type Pin = { id: string; sha: string }
export function pins(mode: SiteConfig['mode']): Pin[] {
  const entries = load<Pin[]>('pins-' + mode, [])
  return Array.isArray(entries)
    ? entries.filter(
        (p) =>
          p &&
          typeof p.id === 'string' &&
          typeof p.sha === 'string' &&
          projectPattern.test(p.id) &&
          shaPattern.test(p.sha),
      )
    : []
}
export function setPin(mode: SiteConfig['mode'], pin: Pin, enabled: boolean) {
  const next = pins(mode).filter(({ id, sha }) => id !== pin.id || sha !== pin.sha)
  if (enabled) next.unshift(pin)
  return persist('pins-' + mode, next)
}

export type Notify = (message: string) => void
export interface CommonProps {
  config: SiteConfig
  author: Author
  likes: string[]
  toggleLike: (id: string) => void
  notify: Notify
}
