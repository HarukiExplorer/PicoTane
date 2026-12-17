import { setTimeout as wait } from 'node:timers/promises'
import { cliApi } from '../server/dev.ts'
import { githubApi, githubLibrary, readGameRun, startGameRun } from '../server/github.ts'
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
  idea: 'BGMと効果音のある空を跳ぶねこ',
  author: { name: 'PicoTane', avatar: 0 },
  createdAt: new Date().toISOString(),
})
const run = await startGameRun(api, request, true)
console.log('https://github.com/' + gamesRepo + '/actions/runs/' + run)
const started = Date.now()
for (;;) {
  await wait(5000)
  const result = await readGameRun(api, run, request.task)
  if (result?.status === 'completed') {
    if (result.conclusion !== 'success') throw new Error('Playtest run ended with ' + result.conclusion)
    const { jobs } = await api<{
      jobs: Array<{ name: string; conclusion: string; steps: Array<{ name: string; conclusion: string }> }>
    }>('actions/runs/' + run + '/jobs')
    if (
      !jobs.some(
        (j) =>
          j.name === 'develop' &&
          j.conclusion === 'success' &&
          ['Develop', 'Playtest'].every((name) =>
            j.steps.some((s) => s.name === name && s.conclusion === 'success'),
          ),
      ) ||
      !jobs.some((j) => j.name === 'submit' && j.conclusion === 'skipped')
    )
      throw new Error('Unexpected job result')
    console.log('GitHub development and browser playtest passed. No game PR was opened.')
    break
  }
  if (Date.now() - started > 12 * 60 * 1000) throw new Error('GitHub job timed out')
}
