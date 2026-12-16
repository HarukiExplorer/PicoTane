import type {
  DurableObjectNamespace,
  DurableObjectState,
  RateLimit,
  Request as CloudflareRequest,
} from '@cloudflare/workers-types'
import { createApi } from './api.ts'
import type { RecordData } from './contract.ts'
import { githubApi, githubLibrary } from './github.ts'

interface Env {
  STUDIO: DurableObjectNamespace
  BUILD_LIMIT: RateLimit
  READ_LIMIT: RateLimit
  GAMES_DISPATCH_TOKEN?: string
  ALLOW_BUILDS?: string
  GAME_ENGINE?: string
}

// One coordinator owns project metadata and the main-branch listing cache.
// All programs, images, history and approvals continue to live in GitHub.
export class Studio {
  private readonly handle: (req: Request) => Promise<Response>
  fetch(req: Request) {
    return this.handle(req)
  }
  constructor(state: DurableObjectState, env: Env) {
    const mode = env.GAMES_DISPATCH_TOKEN && env.ALLOW_BUILDS === 'true' ? 'live' : 'read-only'
    const source = githubLibrary(githubApi(env.GAMES_DISPATCH_TOKEN), {
      mode,
      engine: env.GAME_ENGINE === 'ai' ? 'ai' : 'template',
    })
    this.handle = createApi(source, {
      load: (id) => state.storage.get<RecordData>(id),
      save: (p) => state.storage.put(p.id, p),
    })
  }
}
export default {
  async fetch(request: CloudflareRequest, env: Env) {
    const key = request.headers.get('CF-Connecting-IP') || 'local'
    const limiter = request.method === 'POST' ? env.BUILD_LIMIT : env.READ_LIMIT
    if (!(await limiter.limit({ key })).success) {
      return Response.json(
        { error: 'アクセスが集中しています。1分ほど待ってお試しください。' },
        { status: 429, headers: { 'Retry-After': '60', 'Cache-Control': 'no-store' } },
      )
    }
    return env.STUDIO.getByName('picotane').fetch(request)
  },
}
