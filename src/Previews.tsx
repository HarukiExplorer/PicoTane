import { useEffect, useState } from 'react'
import {
  Bookmark,
  BookmarkCheck,
  CircleAlert,
  ExternalLink,
  Gamepad2,
  GitBranch,
  GitPullRequest,
  Headphones,
  LoaderCircle,
  Play,
  RefreshCw,
} from 'lucide-react'
import { gamesRepo, genres, previewPath } from '../shared/model'
import type { Preview, SiteConfig } from '../shared/model'
import { api, go, humanError, pins, setPin, type Pin, type Notify } from './client'
import { Avatar, Empty } from './ui'
import './previews.css'

type Props = { mode: SiteConfig['mode']; notify: Notify }
const keyFor = ({ id, sha }: Pin) => previewPath(id, sha)

export function PinButton({ mode, pin, notify, removed }: Props & { pin: Pin; removed?: () => void }) {
  const [saved, change] = useState(() => pins(mode).some((item) => keyFor(item) === keyFor(pin)))
  function toggle() {
    if (!setPin(mode, pin, !saved)) return notify('このブラウザに保存できませんでした')
    change(!saved)
    notify(saved ? '試遊室の保存から外しました' : '試遊室の「保存した版」に追加しました')
    if (saved) removed?.()
  }
  return (
    <button
      className="secondary pin"
      aria-pressed={saved}
      onClick={toggle}
      title={saved ? '保存から外す' : 'このブラウザの試遊室に保存'}
    >
      {saved ? <BookmarkCheck size={16} /> : <Bookmark size={16} />}
      {saved ? '保存から外す' : 'この版を保存'}
    </button>
  )
}

export function PullLink({ number }: { number: number }) {
  return (
    <a
      className="text-link"
      href={'https://github.com/' + gamesRepo + '/pull/' + number}
      target="_blank"
      rel="noreferrer"
    >
      <GitPullRequest size={16} />
      PR #{number}
      <ExternalLink size={13} />
    </a>
  )
}

type Item = Pin & { game?: Preview }

async function readSaved(mode: SiteConfig['mode'], page: number) {
  const all = pins(mode)
  const size = 6
  const items = await Promise.all(
    all.slice((page - 1) * size, page * size).map(async (pin): Promise<Item> => {
      try {
        return { ...pin, game: await api.preview(pin.id, pin.sha) }
      } catch {
        return pin
      }
    }),
  )
  return { items, more: all.length > page * size, skipped: 0 }
}

async function readOpen(page: number) {
  const { games, more, skipped } = await api.previews(page)
  return { items: games.map((game) => ({ game, id: game.id, sha: game.revision })), more, skipped }
}

export default function Previews({ mode, notify, saved }: Props & { saved: boolean }) {
  const [items, setItems] = useState<Item[]>([])
  const [busy, setBusy] = useState(true)
  const [issue, setIssue] = useState('')
  const [more, setMore] = useState(false)
  const [incomplete, setIncomplete] = useState(false)
  const [request, setRequest] = useState({ page: 1 })
  const live = mode === 'live'
  const current = live && saved ? '/previews/saved' : '/previews'
  const reload = (page = 1) => {
    setBusy(true)
    setIssue('')
    setRequest({ page })
  }
  useEffect(() => {
    if (mode === 'read-only') return
    let cancelled = false
    const { page } = request
    const load = saved ? readSaved(mode, page) : readOpen(page)
    void load
      .then((result) => {
        if (cancelled) return
        setItems((previous) => {
          const rows = page === 1 ? [] : previous
          const ids = new Set(rows.map((row) => (saved ? keyFor(row) : row.id)))
          return [...rows, ...result.items.filter((row) => !ids.has(saved ? keyFor(row) : row.id))]
        })
        setMore(result.more)
        setIncomplete((old) => (page !== 1 && old) || result.skipped > 0)
      })
      .catch((e) => {
        if (!cancelled) setIssue(humanError(e))
      })
      .finally(() => {
        if (!cancelled) setBusy(false)
      })
    return () => {
      cancelled = true
    }
  }, [request, mode, saved])

  return (
    <main className="wrap trials">
      <div className="trial-heading">
        <h1>
          <Gamepad2 className="green" size={29} />
          試遊室
        </h1>
        <button className="secondary compact" onClick={() => reload()} disabled={busy}>
          <RefreshCw size={15} className={busy ? 'spinning' : ''} />
          更新
        </button>
      </div>
      {live && (
        <div className="trial-tabs" aria-label="試遊版の種類">
          <button aria-pressed={!saved} onClick={() => go('/previews')}>
            <GitPullRequest size={16} />
            レビュー中
          </button>
          <button aria-pressed={saved} onClick={() => go('/previews/saved')}>
            <Bookmark size={16} />
            保存した版
          </button>
        </div>
      )}
      <p className="muted">
        {saved
          ? 'このブラウザに保存した試遊版です。ゲームが更新されても、保存した時点の内容で遊べます。'
          : '公開前のゲームを遊んでみよう。レビュー中の作品を更新順に表示しています。'}
      </p>
      {incomplete && (
        <p role="status" className="notice">
          一部の試遊版を読み込めませんでした。「更新」で再度確認できます。
        </p>
      )}
      <div className="trial-list" aria-busy={busy}>
        {items.map(({ id, sha, game }) => {
          const url = previewPath(id, sha)
          const pin = { id, sha }
          const button = (
            <PinButton pin={pin} mode={mode} notify={notify} removed={saved ? () => reload() : undefined} />
          )
          if (!game)
            return (
              <article key={url} className="trial-card unavailable">
                <CircleAlert />
                <div>
                  <b>この版を読み込めませんでした</b>
                  <p className="muted">{sha.slice(0, 7)}</p>
                </div>
                {button}
              </article>
            )
          return (
            <article key={url} className="trial-card">
              <a
                className="trial-cover cover"
                href={url}
                aria-label={game.title + 'を試遊する'}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
                  e.preventDefault()
                  go(url, false, { from: current })
                }}
              >
                <img src={game.cover} alt="" width={800} height={450} loading="lazy" />
                <span>
                  <Play size={16} fill="currentColor" />
                  試遊する
                </span>
              </a>
              <div className="trial-info">
                <div className="trial-kind">
                  <span>{genres[game.genre]}</span>
                  {game.audio?.version === 2 && game.audio.sfx.length > 0 && (
                    <span>
                      <Headphones size={15} />
                      空間オーディオ
                    </span>
                  )}
                  {game.latest && game.latest !== sha && <span>新版あり</span>}
                </div>
                <h2>{game.title}</h2>
                <div className="byline">
                  <Avatar index={game.author.avatar} size={19} />
                  <span>{game.author.name}</span>
                  <i />
                  <GitBranch size={14} />
                  <code>{sha.slice(0, 7)}</code>
                </div>
                <p>{game.description}</p>
                <div className="actions">
                  {button}
                  {game.pr && <PullLink number={game.pr} />}
                </div>
              </div>
            </article>
          )
        })}
      </div>
      {issue ? (
        <Empty title="試遊版を読み込めませんでした" detail={issue} icon={<CircleAlert size={34} />}>
          <button className="secondary" onClick={() => reload(request.page)}>
            再読み込み
          </button>
        </Empty>
      ) : busy ? (
        <div className="loading" role="status">
          <LoaderCircle className="spinning" />
          試遊版を読み込み中…
        </div>
      ) : more ? (
        <button className="secondary load-more" onClick={() => reload(request.page + 1)}>
          さらに読み込む
        </button>
      ) : (
        !items.length && (
          <Empty
            icon={saved ? <Bookmark size={38} /> : <GitPullRequest size={38} />}
            title={
              saved
                ? '保存した試遊版はありません'
                : incomplete
                  ? '表示できる試遊版がありません'
                  : 'レビュー中の作品はありません'
            }
            detail={saved ? '試遊画面で「この版を保存」を押すと、ここから遊び直せます。' : undefined}
          >
            <button
              className="secondary"
              onClick={() => go(saved && live ? '/previews' : saved ? '/mine' : '/')}
            >
              {saved && live ? 'レビュー中の作品を見る' : saved ? 'マイゲームを開く' : 'ゲーム広場に戻る'}
            </button>
          </Empty>
        )
      )}
    </main>
  )
}
