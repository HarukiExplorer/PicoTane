import { type BuildRequest, type Draft } from '../server/contract.ts'
import {
  branchFor,
  gamesRepo,
  gamesRepoId,
  maxCoverBytes,
  previewPath,
  shaPattern,
} from '../shared/model.ts'
import { metaSchema, serializeMeta, validateCode } from '../shared/validation.ts'

export type GitMethod = 'GET' | 'POST' | 'PATCH'
export type WriteApi = <T>(path: string, method?: GitMethod, body?: unknown) => Promise<T>
export interface PullResponse {
  number: number
  node_id: string
  body: string | null
  state: string
  head: { sha: string; ref: string; repo: { id: number } }
  base: { ref: string; repo: { id: number } }
}

function previewOrigin(origin: string) {
  const url = new URL(origin || 'http://127.0.0.1:5174')
  if (
    (url.protocol !== 'https:' && url.origin !== 'http://127.0.0.1:5174') ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  )
    throw new Error('Invalid application origin')
  return url.origin
}

function previewBody(task: BuildRequest, sha: string, origin: string, audio: Draft['meta']['audio']) {
  const local = origin === 'http://127.0.0.1:5174'
  const soundtrack =
    audio && (audio.bgm || audio.sfx.length)
      ? [
          '- ' +
            (audio.bgm ? 'BGM ' + audio.bgm.bpm + ' BPM' : 'BGMなし') +
            '、効果音' +
            audio.sfx.length +
            '種類。プレイ前に「音量調整」から試聴できます。',
        ]
      : []
  return [
    '<!-- picotane:start -->',
    '## PicoTane',
    '',
    '[このコミットを試遊する](' + origin + previewPath(task.id, sha) + ')',
    '',
    local
      ? '先に本体のディレクトリで `npm run dev:github` を起動してください。'
      : 'ブラウザで動作を確認してください。',
    '',
    '- 試遊対象のコミット `' + sha + '`',
    '- 制作方法は' + (task.engine === 'ai' ? 'AI生成' : 'テンプレート試作') + 'です。',
    ...soundtrack,
    '- 操作や内容と3ファイルの差分を確認してください。検査が実行許可待ちの場合は、内容を確認して「Approve workflows to run」を選択します。',
    '- 必須チェックの成功後、ゲームを公開するにはコード所有者が最新の版をApproveしてください。',
    '- 承認と必須チェックの後、mainに入った作品が公開されます。',
    '<!-- picotane:end -->',
  ].join('\n')
}

export function validateBundle(task: BuildRequest, draft: Draft, cover: Buffer) {
  const meta = metaSchema.parse(draft.meta)
  const metadata = serializeMeta(meta)
  if (
    meta.author.name !== task.author.name ||
    meta.author.avatar !== task.author.avatar ||
    meta.createdAt !== task.createdAt
  )
    throw new Error('Submission metadata mismatch')
  validateCode(draft.code)
  if (
    cover.length < 20 ||
    cover.length > maxCoverBytes ||
    cover.toString('ascii', 0, 4) !== 'RIFF' ||
    cover.toString('ascii', 8, 12) !== 'WEBP' ||
    cover.readUInt32LE(4) + 8 !== cover.length ||
    !['VP8 ', 'VP8L', 'VP8X'].includes(cover.toString('ascii', 12, 16)) ||
    cover.readUInt32LE(16) + 20 > cover.length
  )
    throw new Error('Invalid game cover')
  return metadata
}

// Git's object API provides an atomic three-file commit. No checkout or execution of the game branch.
export async function publishBranch(
  api: WriteApi,
  task: BuildRequest,
  draft: Draft,
  cover: Buffer,
  origin: string,
) {
  const metadata = validateBundle(task, draft, cover)
  const site = previewOrigin(origin)
  const branch = branchFor(task.id)
  const head = gamesRepo.split('/')[0] + ':' + branch
  const [pull] = await api<PullResponse[]>('pulls?state=all&base=main&head=' + encodeURIComponent(head))
  if (
    pull &&
    (pull.state !== 'open' ||
      pull.base.ref !== 'main' ||
      String(pull.base.repo.id) !== gamesRepoId ||
      pull.head.ref !== branch ||
      String(pull.head.repo.id) !== gamesRepoId)
  )
    throw new Error('Unexpected PR or closed game')
  const refs = await api<{ ref: string; object: { sha: string } }[]>('git/matching-refs/heads/' + branch)
  const tip = refs.find((ref) => ref.ref === 'refs/heads/' + branch)?.object.sha
  if (pull && !tip) throw new Error('The PR branch is missing')
  const marker = '[task ' + task.task + ']'
  let sha = tip
  const last = tip ? await api<{ message: string }>('git/commits/' + tip) : null
  if (!last?.message.trim().endsWith(marker)) {
    if ((tip ?? null) !== task.base || Boolean(pull) !== Boolean(task.base))
      throw new Error('The game has a different head')
    const parent = task.base ?? (await api<{ object: { sha: string } }>('git/ref/heads/main')).object.sha
    if (!shaPattern.test(parent)) throw new Error('Invalid parent')
    const commit = await api<{ tree: { sha: string } }>('git/commits/' + parent)
    const image = await api<{ sha: string }>('git/blobs', 'POST', {
      encoding: 'base64',
      content: cover.toString('base64'),
    })
    const file = { mode: '100644', type: 'blob' }
    const tree = await api<{ sha: string }>('git/trees', 'POST', {
      base_tree: commit.tree.sha,
      tree: [
        { ...file, path: branch + '/game.js', content: draft.code },
        { ...file, path: branch + '/game.json', content: metadata },
        { ...file, path: branch + '/cover.webp', sha: image.sha },
      ],
    })
    const result = await api<{ sha: string }>('git/commits', 'POST', {
      tree: tree.sha,
      parents: [parent],
      message: (task.base ? 'Update ' : 'Add ') + 'PicoTane game ' + task.id + ' ' + marker,
    })
    sha = result.sha
    if (!shaPattern.test(sha)) throw new Error('Invalid revision')
    if (task.base) await api('git/refs/heads/' + branch, 'PATCH', { sha, force: false })
    else await api('git/refs', 'POST', { sha, ref: 'refs/heads/' + branch })
  }
  if (!sha || !shaPattern.test(sha)) throw new Error('No commit was saved')
  const summary = previewBody(task, sha, site, draft.meta.audio)
  const old = pull?.body || ''
  const markerBlock = /<!-- picotane:start -->[\s\S]*?<!-- picotane:end -->/
  const body = markerBlock.test(old)
    ? old.replace(markerBlock, () => summary)
    : [summary, old].filter(Boolean).join('\n\n')
  const title = '[PicoTane] ' + draft.meta.title.replaceAll('@', '＠')
  let pr = pull
    ? await api<PullResponse>('pulls/' + pull.number, 'PATCH', { body, title })
    : await api<PullResponse>('pulls', 'POST', { title, body, head: branch, base: 'main', draft: false })
  const samePull = (value: PullResponse) =>
    value.head.ref === branch &&
    value.base.ref === 'main' &&
    String(value.head.repo.id) === gamesRepoId &&
    String(value.base.repo.id) === gamesRepoId &&
    value.state === 'open' &&
    (!pull || (value.number === pull.number && value.node_id === pull.node_id))

  // GitHub can acknowledge the ref update but return the previous head on
  // the subsequent PR edit. Only retry reads of this PR at that exact base.
  if (pull && task.base) {
    for (const delay of [500, 1000, 2000, 4000]) {
      if (!samePull(pr) || pr.head.sha !== task.base || pr.head.sha === sha) break
      await new Promise((resolve) => setTimeout(resolve, delay))
      pr = await api<PullResponse>('pulls/' + pull.number)
    }
  }
  if (!samePull(pr) || pr.head.sha !== sha) throw new Error('PR changed while publishing')
  return { pr, sha, branch }
}

export async function enableReviewedMerge(api: WriteApi, pr: PullResponse) {
  // Never enable automatic merging on a branch without both human and CI gates.
  const rules = await api<
    Array<{
      type: string
      parameters?: {
        require_code_owner_review?: boolean
        dismiss_stale_reviews_on_push?: boolean
        required_status_checks?: Array<{ context: string }>
      }
    }>
  >('rules/branches/main')
  const reviewed = rules.some(
    (r) =>
      r.type === 'pull_request' &&
      r.parameters?.require_code_owner_review &&
      r.parameters.dismiss_stale_reviews_on_push,
  )
  const checked = rules.some(
    (r) =>
      r.type === 'required_status_checks' &&
      r.parameters?.required_status_checks?.some((check) => check.context === 'verify'),
  )
  if (!reviewed || !checked) return false
  const variables = { id: pr.node_id, sha: pr.head.sha }
  const readState = () =>
    api<{
      errors?: unknown[]
      data?: {
        node?: {
          headRefOid: string
          mergeStateStatus: string
          reviewDecision: string | null
          viewerCanEnableAutoMerge: boolean
          autoMergeRequest?: { enabledAt: string } | null
          reviewRequests?: {
            nodes?: { asCodeOwner: boolean; requestedReviewer?: { login?: string } | null }[]
          }
        }
      }
    }>('graphql', 'POST', {
      query: `query Review($id: ID!) {
      node(id: $id) {
        ... on PullRequest {
          headRefOid mergeStateStatus reviewDecision viewerCanEnableAutoMerge
          autoMergeRequest { enabledAt }
          reviewRequests(first: 20) {
            nodes { asCodeOwner requestedReviewer { ... on User { login } } }
          }
        }
      }
    }`,
      variables: { id: pr.node_id },
    })
  let state = await readState()
  // The first query after a push can start GitHub's mergeability computation.
  // Retry only the read on this exact commit. Never retry the mutation.
  for (const delay of [1000, 2000, 4000]) {
    const current = state.data?.node
    if (state.errors?.length || current?.headRefOid !== pr.head.sha) return false
    if (current.autoMergeRequest || current.mergeStateStatus !== 'UNKNOWN') break
    await new Promise((resolve) => setTimeout(resolve, delay))
    state = await readState()
  }
  const node = state.data?.node
  if (state.errors?.length || !node || node.headRefOid !== pr.head.sha) return false
  if (node.autoMergeRequest) return true
  if (node.mergeStateStatus === 'UNKNOWN') return false
  if (!node.viewerCanEnableAutoMerge) return false
  // GitHub may leave reviewDecision null when only the path-based CODEOWNERS
  // rule applies. Require a blocking review request for the actual human owner.
  const pendingOwner =
    node.reviewDecision === null &&
    node.mergeStateStatus === 'BLOCKED' &&
    node.reviewRequests?.nodes?.some(
      (r) => r.asCodeOwner && r.requestedReviewer?.login === gamesRepo.split('/')[0],
    )
  if (!pendingOwner && node.reviewDecision !== 'REVIEW_REQUIRED' && node.reviewDecision !== 'APPROVED')
    return false
  const result = await api<{
    data?: { enablePullRequestAutoMerge?: { pullRequest?: { number: number } } }
  }>('graphql', 'POST', {
    query:
      'mutation Enable($id: ID!, $sha: GitObjectID!) { enablePullRequestAutoMerge(input: {pullRequestId:$id, expectedHeadOid:$sha, mergeMethod:SQUASH}) { pullRequest { number } } }',
    variables,
  })
  return result.data?.enablePullRequestAutoMerge?.pullRequest?.number === pr.number
}
