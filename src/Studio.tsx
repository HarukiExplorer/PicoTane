import { useEffect, useState } from 'react'
import {
  ArrowUpRight,
  BadgeCheck,
  Check,
  CircleAlert,
  CircleDot,
  ExternalLink,
  Gamepad2,
  GitBranch,
  GitPullRequest,
  Link2,
  LoaderCircle,
  RefreshCw,
  RotateCcw,
} from 'lucide-react'
import {
  activeSteps,
  branchFor,
  gamesRepo,
  genres,
  isActive,
  maxIdea,
  previewPath,
  shaPattern,
} from '../shared/model'
import type { Listing, Preview, Project, SiteConfig } from '../shared/model'
import { api, go, humanError } from './client'
import type { CommonProps, Notify } from './client'
import { statusText } from './Home'
import { Avatar, Back, Empty, Like, Modal } from './ui'
import Player from './Player'
import { PinButton, PullLink } from './Previews'

const repoUrl = 'https://github.com/' + gamesRepo

function useProject(id: string | undefined, live: boolean) {
  const [project, update] = useState<Project | null>(null)
  const [error, fail] = useState('')
  const [nonce, reload] = useState(0)
  useEffect(() => {
    if (!id) return
    let closed = false
    let timer: number
    const fetchProject = async () => {
      try {
        const data = await api.project(id)
        if (closed) return
        update(data)
        fail('')
        if (isActive(data.status) || data.status === 'merged' || (live && data.status === 'review'))
          timer = window.setTimeout(fetchProject, data.status === 'review' ? 22000 : live ? 4000 : 580)
      } catch (e) {
        if (!closed) fail(humanError(e))
      }
    }
    void fetchProject()
    return () => {
      closed = true
      clearTimeout(timer)
    }
  }, [id, live, nonce])
  return {
    project,
    error,
    retry: () => {
      fail('')
      reload((n) => n + 1)
    },
    update,
  }
}

export function Work({ id, config, notify }: { id: string; config: SiteConfig; notify: Notify }) {
  const live = config.mode === 'live'
  const { project, error, retry, update } = useProject(id, live)
  const [busy, setBusy] = useState(false)
  const [idea, edit] = useState('')
  useEffect(() => {
    if (project) {
      if (project.status === 'failed') edit(project.idea || '')
      else if (!isActive(project.status) && project.versions[0])
        go(previewPath(id, project.versions[0].sha), true)
    }
  }, [project, id])
  const steps = ['依頼を受け付け', 'ゲームを制作', 'ブラウザで動作確認', '開発ブランチに保存']
  const index = project ? activeSteps.findIndex((step) => step === project.status) : 0
  async function again() {
    if (!project || (!project.retrySave && !idea.trim()) || busy) return
    setBusy(true)
    try {
      if (project.retrySave) {
        if (!project.run) throw new Error('実行IDが見つかりません。')
        update(await api.retrySave(id, project.run))
      } else update(await api.revise(id, idea.trim(), project.versions[0]?.sha || null))
      retry()
    } catch (e) {
      notify(humanError(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="wrap page studio-page">
      <Back to="/mine" label="マイゲームに戻る" />
      {error ? (
        <Empty title="制作情報を開けませんでした" detail={error}>
          <button className="secondary" onClick={retry}>
            再読み込み
          </button>
        </Empty>
      ) : (
        <div className="work-panel">
          <img src="/seed.svg" width={70} height={70} className="bouncing" alt="" />
          {project?.status === 'failed' ? (
            <>
              <h1>{project.retrySave ? 'GitHubへの保存に失敗しました' : '制作を完了できませんでした'}</h1>
              <p className="muted">{project.error}</p>
              {live && project.run && (
                <button className="secondary" onClick={retry}>
                  <RefreshCw size={16} />
                  制作状況を再確認
                </button>
              )}
              {project.owner && project.retrySave && (
                <button className="primary" disabled={busy} onClick={() => void again()}>
                  <RotateCcw size={17} />
                  保存だけを再試行
                </button>
              )}
              {project.owner && !project.retrySave && (
                <>
                  <textarea
                    className="field"
                    aria-label="アイデアを修正"
                    rows={3}
                    value={idea}
                    onChange={(e) => edit(e.target.value)}
                    maxLength={maxIdea}
                  />
                  {config.engine === 'ai' && (
                    <p className="muted">
                      再試行するとAIに再送信され、追加の利用料金が発生する場合があります。
                    </p>
                  )}
                  <button className="primary" disabled={!idea.trim() || busy} onClick={() => void again()}>
                    <RotateCcw size={17} />
                    再試行する
                  </button>
                </>
              )}
              {project.versions[0] && (
                <button className="text-link" onClick={() => go(previewPath(id, project.versions[0].sha))}>
                  前の試遊版を開く
                </button>
              )}
            </>
          ) : (
            <>
              <h1>{config.engine === 'ai' ? 'AIがゲームを制作中' : 'ゲームを試作中'}</h1>
              <p className="muted">この画面を閉じても、マイゲームから進み具合を確認できます。</p>
              <ol className="work-steps" aria-live="polite">
                {steps.map((s, i) => (
                  <li key={s} className={i < index ? 'done' : i === index ? 'doing' : ''}>
                    {i < index ? (
                      <Check />
                    ) : i === index ? (
                      <LoaderCircle className="spinning" />
                    ) : (
                      <CircleDot />
                    )}
                    {s}
                  </li>
                ))}
              </ol>
            </>
          )}
          {live && project?.run && (
            <a
              className="text-link"
              href={repoUrl + '/actions/runs/' + project.run}
              target="_blank"
              rel="noreferrer"
            >
              GitHub Actionsで確認
              <ExternalLink size={14} />
            </a>
          )}
        </div>
      )}
    </main>
  )
}

function Review({
  project,
  update,
  sha,
  config,
  notify,
  refresh,
}: {
  project: Project
  update: (p: Project) => void
  sha: string
  config: SiteConfig
  notify: Notify
  refresh: () => void
}) {
  const [edit, setEdit] = useState('')
  const [busy, setBusy] = useState(false)
  const [dialog, show] = useState<'approve' | 'revise' | 'close' | ''>('')
  const local = config.mode === 'local'
  const latest = project.versions[0]?.sha === sha
  const owner = project.owner && project.status === 'review' && latest
  async function decide() {
    const action = dialog
    show('')
    if (!action || busy) return
    setBusy(true)
    try {
      if (action === 'revise') {
        await api.revise(project.id, edit.trim(), sha)
        go('/projects/' + project.id)
      } else {
        const saved = await api.review(project.id, sha, action)
        update(saved)
        refresh()
        notify(action === 'approve' ? 'ローカルのゲーム広場に公開しました' : '公開を見送りました')
      }
    } catch (e) {
      notify(humanError(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="review-panel">
      <div className="review-title">
        <h2>
          <GitBranch size={21} />
          開発ブランチ
        </h2>
        <span className={'status ' + project.status}>{statusText[project.status]}</span>
      </div>
      <div className="commit-row">
        <code>{branchFor(project.id)}</code>
        <select
          aria-label="試遊するバージョン"
          className="select-field"
          value={sha}
          onChange={(e) => go(previewPath(project.id, e.target.value))}
        >
          {project.versions.map((v, i) => (
            <option key={v.sha} value={v.sha}>
              v{project.versions.length - i} · {v.sha.slice(0, 7)} {i === 0 ? '（最新）' : ''}
            </option>
          ))}
        </select>
        {!!project.pr && (
          <a className="secondary" href={repoUrl + '/pull/' + project.pr} rel="noreferrer" target="_blank">
            <GitPullRequest size={17} />
            PR #{project.pr} <ExternalLink size={14} />
          </a>
        )}
      </div>
      {!latest && project.versions[0] && (
        <button className="text-link" onClick={() => go(previewPath(project.id, project.versions[0].sha))}>
          最新版を開く
          <ArrowUpRight size={15} />
        </button>
      )}
      {isActive(project.status) && (
        <button className="text-link" onClick={() => go('/projects/' + project.id)}>
          新しい版の進み具合を見る
        </button>
      )}
      {project.status === 'failed' && (
        <button className="text-link" onClick={() => go('/projects/' + project.id)}>
          制作エラーを確認
        </button>
      )}
      {project.status === 'published' && (
        <button
          className="primary"
          onClick={() => {
            refresh()
            go('/play/' + project.id)
          }}
        >
          <BadgeCheck size={17} />
          公開版で遊ぶ
        </button>
      )}
      {owner && (
        <>
          <div className="revision">
            <label htmlFor="edit">変更したいところはありますか？</label>
            <textarea
              id="edit"
              className="field"
              value={edit}
              onChange={(e) => setEdit(e.target.value)}
              rows={2}
              placeholder="例：もう少しゆっくりにして、背景を青くしたい"
              maxLength={maxIdea}
            />
            <div className="actions">
              <button className="secondary" disabled={busy || !edit.trim()} onClick={() => show('revise')}>
                <RefreshCw size={16} />
                修正して試遊
              </button>
              {local && (
                <>
                  <button className="text-link decline" disabled={busy} onClick={() => show('close')}>
                    見送る
                  </button>
                  <button className="primary" disabled={busy} onClick={() => show('approve')}>
                    <Check size={17} />
                    承認して公開
                  </button>
                </>
              )}
            </div>
          </div>
          <p className="fine-print">
            {local
              ? 'ローカル環境での確認用です。GitHubや本番環境には反映されません。'
              : 'GitHubでレビューを受け、承認と必須チェックを経て公開されます。'}
            {config.engine === 'template' &&
              ' テンプレート版は「速く」「ゆっくり」「青く」などに対応します。'}
          </p>
        </>
      )}
      {dialog && (
        <Modal
          close={() => show('')}
          title={
            dialog === 'approve'
              ? 'ローカルで公開しますか？'
              : dialog === 'close'
                ? '公開を見送りますか？'
                : 'この内容で修正しますか？'
          }
        >
          <p className="muted">
            {dialog === 'approve'
              ? '試遊した版（' +
                sha.slice(0, 7) +
                '）をこのパソコンのゲーム広場に追加します。外部には公開されません。'
              : dialog === 'close'
                ? 'この作品の制作を終了します。ゲーム広場には表示されません。'
                : (local
                    ? '同じ開発ブランチに新しい版を保存します。'
                    : '変更内容をGitHub Actionsに送信し、同じPRに新しい版を追加します。') +
                  ' 前の版も引き続き試遊できます。'}
          </p>
          {dialog === 'revise' && config.engine === 'ai' && (
            <p className="muted">
              修正内容と前の版のタイトル、コード、音のデータをAIに送信します。利用料金が発生する場合があります。
            </p>
          )}
          {dialog === 'revise' && <p className="notice">{edit}</p>}
          <button className="primary full" onClick={() => void decide()}>
            {dialog === 'approve' ? 'ローカルで公開する' : dialog === 'close' ? '見送る' : '修正を開始'}
          </button>
        </Modal>
      )}
    </section>
  )
}

type PlayProps = CommonProps & {
  id: string
  sha?: string
  games: Listing[] | null
  catalogError: string
  refresh: () => void
}
export function PlayPage({
  id,
  sha,
  games,
  likes,
  config,
  toggleLike,
  notify,
  refresh,
  catalogError,
}: PlayProps) {
  const [preview, setPreview] = useState<Preview | null>(null)
  const [error, fail] = useState('')
  const [share, setShare] = useState('')
  const { project, update } = useProject(sha ? id : undefined, config.mode === 'live')
  useEffect(() => {
    if (!sha) return
    let off = false
    if (!shaPattern.test(sha)) fail('試遊URLが無効です。')
    else
      api
        .preview(id, sha)
        .then((g) => {
          if (!off) setPreview(g)
        })
        .catch((e) => {
          if (!off) fail(humanError(e))
        })
    return () => {
      off = true
    }
  }, [id, sha])
  const from =
    sha && (history.state?.from === '/previews' || history.state?.from === '/previews/saved')
      ? history.state.from
      : undefined
  const game = sha ? preview : games?.find((g) => g.id === id)
  async function copy() {
    try {
      await navigator.clipboard.writeText(location.href)
      notify(sha ? '試遊リンクをコピーしました' : 'リンクをコピーしました')
    } catch {
      setShare(location.href)
    }
  }
  if (!game) {
    const problem = sha ? error : catalogError || (games ? '公開されたゲームが見つかりません。' : '')
    return (
      <main className="wrap page">
        <Back />
        {problem ? (
          <Empty icon={<CircleAlert size={40} />} title="ゲームを開けませんでした" detail={problem}>
            <button className="secondary" onClick={() => window.location.reload()}>
              再読み込み
            </button>
          </Empty>
        ) : (
          <div className="loading">
            <LoaderCircle className="spinning" />
            読み込み中…
          </div>
        )}
      </main>
    )
  }
  return (
    <main className="wrap page">
      <div className="page-back">
        <Back
          to={from ?? (project?.owner ? '/mine' : '/')}
          label={from ? '試遊室に戻る' : project?.owner ? 'マイゲームに戻る' : 'ゲーム広場に戻る'}
        />
        {sha && (
          <span className="preview-label">
            <GitBranch size={16} />
            試遊版 · {sha.slice(0, 7)}
          </span>
        )}
      </div>
      <div className="play-layout">
        <Player game={game} preview={!!sha} />
        <aside className="game-detail">
          <span className="genre-label">{genres[game.genre]}</span>
          <h1>{game.title}</h1>
          <div className="byline">
            <Avatar index={game.author.avatar} size={25} />
            {game.author.name}
          </div>
          <p>{game.description}</p>
          <h3>
            <Gamepad2 size={19} />
            遊び方
          </h3>
          <p>{game.controls}</p>
          <div className="actions">
            <button className="secondary" onClick={() => void copy()}>
              <Link2 size={17} />
              {sha ? '試遊リンクをコピー' : 'リンクをコピー'}
            </button>
            {sha && config.mode !== 'read-only' && (
              <PinButton key={config.mode} mode={config.mode} pin={{ id, sha }} notify={notify} />
            )}
            {!sha && <Like on={likes.includes(id)} toggle={() => toggleLike(id)} />}
          </div>
          {share && (
            <input
              aria-label="共有用URL"
              value={share}
              readOnly
              className="field"
              onFocus={(e) => e.target.select()}
            />
          )}
          {config.mode === 'local' && (
            <small className="local-note">リンクは同じローカル環境で利用できます。</small>
          )}
        </aside>
      </div>
      {sha && project && (
        <Review
          project={project}
          update={update}
          sha={sha}
          config={config}
          refresh={refresh}
          notify={notify}
        />
      )}
      {sha && !project && (
        <div className="actions preview-links">
          <p className="fine-print">コミットを指定した試遊版です。編集は制作したブラウザから行えます。</p>
          {preview?.pr && <PullLink number={preview.pr} />}
          {preview?.latest && preview.latest !== sha && (
            <button className="text-link" onClick={() => go(previewPath(id, preview.latest!))}>
              最新版を開く
              <ArrowUpRight size={15} />
            </button>
          )}
        </div>
      )}
    </main>
  )
}
