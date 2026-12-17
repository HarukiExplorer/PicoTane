import { readFile } from 'node:fs/promises'
import { gamesRepo } from '../shared/model.ts'
import { apiVersion } from '../server/github.ts'
import { readRequest } from './action-input.ts'
import { publishBranch, enableReviewedMerge, type WriteApi } from './pull-request.ts'

if (
  process.env.GITHUB_REPOSITORY !== gamesRepo ||
  process.env.GITHUB_REF !== 'refs/heads/main' ||
  process.env.GITHUB_EVENT_NAME !== 'workflow_dispatch' ||
  !process.env.GITHUB_TOKEN
)
  throw new Error('Submission is only available on the game repository default branch')
const task = await readRequest()
const api: WriteApi = async (path, method = 'GET', body) => {
  const target = path === 'graphql' ? 'graphql' : 'repos/' + gamesRepo + '/' + path
  const response = await fetch('https://api.github.com/' + target, {
    method,
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'PicoTane',
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': apiVersion,
      Authorization: 'Bearer ' + process.env.GITHUB_TOKEN,
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!response.ok) throw new Error(method + ' ' + path + ' returned HTTP ' + response.status)
  return response.status === 204 ? undefined : response.json()
}

const draft = {
  meta: JSON.parse(await readFile('candidate/game.json', 'utf8')),
  code: await readFile('candidate/game.js', 'utf8'),
}
const { pr, branch } = await publishBranch(
  api,
  task,
  draft,
  await readFile('candidate/cover.webp'),
  process.env.PICOTANE_URL || '',
)
console.log('Pull request #' + pr.number + ' is available for human review.')
// GITHUB_TOKEN does not reliably start normal PR workflows without approval.
// Dispatch the same read-only validation on the generated branch explicitly.
try {
  await api('actions/workflows/verify.yml/dispatches', 'POST', { ref: branch })
} catch {
  console.warn('::warning::Please start the game validation workflow on this branch.')
}
try {
  if (await enableReviewedMerge(api, pr))
    console.log('Auto-merge enabled. GitHub still requires owner approval and CI.')
  else console.warn('::warning::Auto-merge unavailable. Merge manually after checking approval and CI.')
} catch {
  console.warn('::warning::Auto-merge unavailable. Both protection gates remain in effect.')
}
