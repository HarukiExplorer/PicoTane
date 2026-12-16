import { setTimeout as wait } from 'node:timers/promises'
import { cliApi } from '../server/dev.ts'
import { githubApi, githubLibrary } from '../server/github.ts'
import { gamesRepo, randomId } from '../shared/model.ts'
import { requestSchema } from '../server/contract.ts'

const api = process.env.GAMES_DISPATCH_TOKEN ? githubApi(process.env.GAMES_DISPATCH_TOKEN) : cliApi
const source = githubLibrary(api, { mode: 'live', engine: 'template' })
const listing = await source.list()
console.log('Verified main catalog for ' + gamesRepo + ' (' + listing.length + ' games)')
const request = requestSchema.parse({
  id: randomId(),
  task: randomId(),
  engine: 'template',
  base: null,
  idea: '空を跳ぶねこ',
  author: { name: 'PicoTane', avatar: 0 },
  createdAt: new Date().toISOString(),
})
const { workflow_run_id: run } = await api<{ workflow_run_id: number }>(
  'actions/workflows/generate.yml/dispatches',
  {
    ref: 'main',
    inputs: { task: request.task, request: JSON.stringify(request), check_only: true },
  },
)
if (!Number.isSafeInteger(run)) throw new Error('No workflow run ID was returned')
console.log('https://github.com/' + gamesRepo + '/actions/runs/' + run)
const started = Date.now()
for (;;) {
  await wait(5000)
  const result = await api<{
    status: string
    conclusion: string | null
    display_title: string
    head_branch: string
    event: string
  }>('actions/runs/' + run)
  if (
    result.display_title !== 'PicoTane / ' + request.task ||
    result.head_branch !== 'main' ||
    result.event !== 'workflow_dispatch'
  )
    throw new Error('Unrelated run returned by GitHub')
  if (result.status === 'completed') {
    if (result.conclusion !== 'success') throw new Error('Playtest run ended with ' + result.conclusion)
    const { jobs } = await api<{ jobs: Array<{ name: string; conclusion: string }> }>(
      'actions/runs/' + run + '/jobs',
    )
    if (
      !jobs.some((j) => j.name === 'develop' && j.conclusion === 'success') ||
      jobs.some((j) => j.name === 'submit' && j.conclusion !== 'skipped')
    )
      throw new Error('Unexpected job result')
    console.log('GitHub development and browser playtest passed. No game PR was opened.')
    break
  }
  if (Date.now() - started > 12 * 60 * 1000) throw new Error('GitHub job timed out')
}
