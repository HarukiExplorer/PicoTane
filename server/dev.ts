import { execFile } from 'node:child_process'
import { resolve } from 'node:path'
import { Readable } from 'node:stream'
import type { Connect } from 'vite'
import { gamesRepo } from '../shared/model.ts'
import { createApi } from './api.ts'
import { githubApi, githubLibrary, apiVersion } from './github.ts'
import type { GitRequest } from './github.ts'
import { localLibrary, localStore } from './local.ts'

export const cliApi: GitRequest = (path, body) =>
  new Promise((ok, fail) => {
    const args = ['api', 'repos/' + gamesRepo + '/' + path, '-H', 'X-GitHub-Api-Version: ' + apiVersion]
    if (body) args.push('--method', 'POST', '--input', '-')
    const child = execFile(
      'gh',
      args,
      { windowsHide: true, timeout: 20000, maxBuffer: 8 * 1024 * 1024 },
      (error, stdout) => {
        if (error) {
          fail(new Error('GitHub CLI failed'))
          return
        }
        try {
          ok(stdout.trim() ? JSON.parse(stdout) : undefined)
        } catch {
          fail(new Error('Invalid GitHub response'))
        }
      },
    )
    child.stdin?.on('error', () => {})
    child.stdin?.end(body ? JSON.stringify(body) : undefined)
  })

export async function devApi(mode: string): Promise<Connect.NextHandleFunction> {
  const live = mode === 'github' || mode === 'github-ai'
  const engine = mode === 'ai' || mode === 'github-ai' ? 'ai' : 'template'
  const folder = resolve(process.env.PICOTANE_LOCAL_DIR || '.local', live ? 'github' : 'offline')
  const store = await localStore(folder)
  const source = live
    ? githubLibrary(
        process.env.GAMES_DISPATCH_TOKEN ? githubApi(process.env.GAMES_DISPATCH_TOKEN) : cliApi,
        { mode: 'live', engine },
      )
    : await localLibrary(folder, engine)
  const handle = createApi(source, store)
  return async (req, res, next) => {
    if (!req.url?.startsWith('/api/')) return next()
    const host = req.headers.host || ''
    if (!/^(localhost|127\.0\.0\.1|\[::1\])(:[0-9]+)?$/i.test(host)) {
      res.writeHead(403).end()
      return
    }
    const post = req.method === 'POST'
    const init: RequestInit & { duplex?: string } = {
      headers: req.headers as HeadersInit,
      method: req.method,
      ...(post ? { body: Readable.toWeb(req) as ReadableStream<Uint8Array>, duplex: 'half' } : {}),
    }
    try {
      const response = await handle(new Request('http://' + host + req.url, init))
      res.writeHead(response.status, Object.fromEntries(response.headers))
      res.end(Buffer.from(await response.arrayBuffer()))
    } catch {
      res.writeHead(500).end()
    }
  }
}
