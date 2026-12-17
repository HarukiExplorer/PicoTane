import { useEffect, useRef, useState } from 'react'
import {
  ArrowDownWideNarrow,
  ArrowRight,
  Check,
  ChevronDown,
  CircleAlert,
  Dices,
  Flag,
  Folder,
  Gamepad2,
  Heart,
  Headphones,
  Lightbulb,
  LoaderCircle,
  Music2,
  Play,
  Puzzle,
  Search,
  Sparkles,
  Smile,
  Zap,
} from 'lucide-react'
import { genres, maxIdea, previewPath } from '../shared/model'
import type { Genre, Listing, Project } from '../shared/model'
import { api, go, humanError, load, newId, persist, remember, userGames } from './client'
import type { CommonProps } from './client'
import { ArcadeIcon, Avatar, Empty, Like, Modal, Star } from './ui'

import SoundSamples from './SoundSamples'

const examples = [
  '空を飛ぶネコが、雲を跳び移ってコインを集めるゲーム',
  '夜のネオン街をスポーツカーで疾走するレースゲーム',
  '同じ色のゼリーをつなげて消すパズル。ベルのBGMと弾ける効果音をつけて',
  '宇宙飛行士が隕石を避けながら星を集めるゲーム',
  'うさぎのDJと一緒に音楽を奏でるリズムゲーム',
  '魔法の森を木の葉で飛んで、光る輪をくぐるゲーム',
  '海の生き物たちのカードで遊ぶ神経衰弱',
  '空から降ってくるいちごをバスケットでキャッチするゲーム',
]
const genreIcons = {
  action: Zap,
  puzzle: Puzzle,
  race: Flag,
  arcade: Gamepad2,
  rhythm: Music2,
  casual: Smile,
}

function Hero({ config, author, notify }: CommonProps) {
  const [idea, setIdea] = useState(() => load('prompt', ''))
  const [pending, setPending] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [samples, setSamples] = useState(() => location.hash === '#sound')
  function closeSamples() {
    setSamples(false)
    if (location.hash === '#sound') history.replaceState(null, '', location.pathname + location.search)
  }
  const [warn, setWarn] = useState(false)
  const textarea = useRef<HTMLTextAreaElement>(null)
  const shuffle = useRef(Math.floor(Math.random() * examples.length))
  const requestId = useRef<string | undefined>(undefined)
  function change(value: string) {
    if (value !== idea) requestId.current = undefined
    setIdea(value)
    setWarn(false)
    persist('prompt', value)
  }
  function inspire() {
    if (examples[shuffle.current] === idea) shuffle.current = (shuffle.current + 1) % examples.length
    change(examples[shuffle.current])
    shuffle.current = (shuffle.current + 1) % examples.length
    textarea.current?.focus()
  }
  async function submit(confirmed = false) {
    if (pending) return
    if (!idea.trim()) {
      textarea.current?.focus()
      setWarn(true)
      return
    }
    if (config.mode === 'read-only') {
      notify('現在は公開ゲームのプレイのみ利用できます')
      return
    }
    if (!confirmed && (config.mode === 'live' || config.engine === 'ai')) {
      setConfirm(true)
      return
    }
    setConfirm(false)
    setPending(true)
    try {
      const id = (requestId.current ??= newId())
      const project = await api.create(id, idea.trim(), author)
      persist('prompt', '')
      remember(config.mode, project.id)
      go('/projects/' + project.id)
    } catch (error) {
      notify(humanError(error))
    } finally {
      setPending(false)
    }
  }
  return (
    <>
      <section className="hero" aria-labelledby="hero-heading">
        <div className="night" aria-hidden="true" />
        <div className="maker">
          <h1 id="hero-heading">
            <span className="sparkles left">
              <Star />
              <Star size={13} />
            </span>
            どんなゲームをつくる？
            <span className="sparkles right">
              <Star />
              <Star size={13} />
            </span>
          </h1>
          <p className="lead">アイデアを入力して、AIと一緒にゲームをつくろう。</p>
          <div className={'composer' + (warn ? ' invalid' : '')}>
            <textarea
              aria-label="ゲームのアイデア"
              aria-invalid={warn}
              ref={textarea}
              id="idea"
              rows={2}
              maxLength={maxIdea}
              disabled={pending}
              placeholder="例：夜空を飛ぶネコが星を集めるゲーム。BGMと効果音もつけて"
              value={idea}
              onChange={(e) => change(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  void submit()
                }
              }}
            />
            <div className="composer-footer">
              <button className="dice" onClick={inspire} disabled={pending}>
                <Dices size={19} />
                おまかせ
              </button>
              <button
                className="dice sound-launch"
                aria-label="サウンドを試す"
                title="サウンドを試す"
                onClick={() => setSamples(true)}
                disabled={pending}
              >
                <Headphones size={18} />
                <span>サウンド</span>
              </button>
              <span className="limit">
                {idea.length}
                <span> / {maxIdea}</span>
              </span>
              <button className="primary create" onClick={() => void submit()} disabled={pending}>
                {pending ? (
                  <LoaderCircle className="spinning" size={19} />
                ) : (
                  <Sparkles size={19} strokeWidth={2.45} />
                )}
                ゲームをつくる
              </button>
            </div>
          </div>
          {warn ? (
            <div className="hero-info error" role="alert">
              ゲームのアイデアを入力してください
            </div>
          ) : config.mode === 'read-only' ? (
            <div className="hero-info mode">現在はプレイ専用です</div>
          ) : config.engine === 'template' ? (
            <div className="hero-info mode" title="AIを呼び出さず、入力に合うサンプルを使って試作します">
              {config.mode === 'local' ? 'ローカル版' : 'GitHub連携版'} · テンプレートで試作
            </div>
          ) : (
            <div className="hero-info mode">
              {config.mode === 'local' ? 'ローカル版' : 'GitHub連携版'} · AIで制作
            </div>
          )}
        </div>
      </section>
      {samples && (
        <SoundSamples
          idea={idea}
          close={closeSamples}
          ai={config.engine === 'ai'}
          choose={(value) => {
            change(value)
            requestAnimationFrame(() => textarea.current?.focus())
          }}
        />
      )}
      {confirm && (
        <Modal title="制作を開始しますか？" close={() => setConfirm(false)}>
          <p className="muted">
            {config.mode === 'live'
              ? 'アイデアをGitHub Actionsに送信します。作品とプレイヤー名は公開リポジトリのPRに含まれます。'
              : 'このアイデアをAIに送信します。'}
            {config.engine === 'ai' && ' AIの利用料金が発生する場合があります。'}{' '}
            個人情報は入力しないでください。
          </p>
          <p className="notice">{idea}</p>
          <button className="primary full" onClick={() => void submit(true)}>
            制作を開始
          </button>
        </Modal>
      )}
    </>
  )
}

function Card({ game, likes, toggleLike }: { game: Listing } & Pick<CommonProps, 'likes' | 'toggleLike'>) {
  return (
    <article className="game-card">
      <a
        href={'/play/' + game.id}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
          e.preventDefault()
          go('/play/' + game.id)
        }}
        aria-label={game.title + 'で遊ぶ'}
      >
        <div className="cover">
          <img src={game.cover} alt="" decoding="async" width={800} height={450} />
          <span className="play-fab">
            <Play fill="currentColor" size={20} />
          </span>
        </div>
        <div className="game-info">
          <h3 title={game.title}>{game.title}</h3>
        </div>
        <div className="byline">
          <Avatar index={game.author.avatar} size={21} />
          <span>{game.author.name}</span>
          <i /> {genres[game.genre]}
        </div>
      </a>
      <Like on={likes.includes(game.id)} toggle={() => toggleLike(game.id)} />
    </article>
  )
}
const sorts = { new: '新着順', recent: '最近遊んだ順', title: 'タイトル順' }

function Sort({ sort, change }: { sort: keyof typeof sorts; change: (s: keyof typeof sorts) => void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [])
  return (
    <div
      className="sort"
      ref={box}
      onKeyDown={(e) => {
        if (e.key === 'Escape') setOpen(false)
      }}
    >
      <button className="sort-trigger" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ArrowDownWideNarrow size={17} />
        {sorts[sort]}
        <ChevronDown size={15} />
      </button>
      {open && (
        <div className="pop sort-menu">
          {(Object.keys(sorts) as Array<keyof typeof sorts>).map((id) => (
            <button
              aria-pressed={sort === id}
              key={id}
              onClick={() => {
                change(id)
                setOpen(false)
              }}
            >
              {sorts[id]}
              {id === sort && <Check size={16} />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function Home({
  path,
  games,
  error,
  query,
  reset,
  retry,
  ...common
}: CommonProps & {
  path: string
  games: Listing[] | null
  error: string
  query: string
  reset: () => void
  retry: () => void
}) {
  const [genre, filter] = useState<Genre | 'all'>('all')
  const [sort, setSort] = useState<keyof typeof sorts>('new')
  const starred = path === '/favorites'
  const played = load<Record<string, number>>('played', {})
  const match = query.normalize('NFKC').trim().toLowerCase()
  const visible = (games || [])
    .filter((g) => {
      const text = (g.title + ' ' + g.author.name + ' ' + genres[g.genre] + ' ' + g.description)
        .normalize('NFKC')
        .toLowerCase()
      return (
        (!starred || common.likes.includes(g.id)) &&
        (genre === 'all' || g.genre === genre) &&
        match.split(/\s+/).every((q) => text.includes(q))
      )
    })
    .sort((a, b) =>
      sort === 'recent'
        ? (played[b.id] || 0) - (played[a.id] || 0)
        : sort === 'title'
          ? a.title.localeCompare(b.title, 'ja')
          : b.createdAt.localeCompare(a.createdAt),
    )
  const emptyLikes = starred && !common.likes.length
  return (
    <main>
      {!starred && !match && <Hero {...common} />}
      <section className={'wrap library' + (starred || match ? ' standalone' : '')} id="library">
        <div className="section-head">
          <h2>
            {starred ? (
              <Heart className="green" size={26} />
            ) : match ? (
              <Search className="green" size={25} />
            ) : (
              <ArcadeIcon />
            )}
            {starred ? 'お気に入り' : match ? '検索結果' : 'みんなのゲーム'}
            {!!match && <small>{visible.length} 件</small>}
          </h2>
          <Sort sort={sort} change={setSort} />
        </div>
        {match && (
          <div className="query-line">
            「{query}」
            <button className="text-link" onClick={reset}>
              検索をクリア
            </button>
          </div>
        )}
        <div className="genres" aria-label="ジャンル">
          <button aria-pressed={genre === 'all'} onClick={() => filter('all')}>
            すべて
          </button>
          {(Object.keys(genres) as Genre[]).map((id) => {
            const Icon = genreIcons[id]
            return (
              <button key={id} aria-pressed={genre === id} onClick={() => filter(id)}>
                <Icon size={16} />
                {genres[id]}
              </button>
            )
          })}
        </div>
        {error ? (
          <Empty title="ゲームを読み込めませんでした" detail={error} icon={<CircleAlert size={36} />}>
            <button className="secondary" onClick={retry}>
              再読み込み
            </button>
          </Empty>
        ) : !games ? (
          <div className="cards" aria-busy="true">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="skeleton" />
            ))}
          </div>
        ) : visible.length ? (
          <div className="cards">
            {visible.map((game) => (
              <Card key={game.id} game={game} {...common} />
            ))}
          </div>
        ) : emptyLikes ? (
          <Empty
            icon={<Heart size={39} />}
            title="お気に入りはまだありません"
            detail="気になるゲームのハートを押すと、ここからいつでも遊べます。"
          >
            <button
              className="secondary"
              onClick={() => {
                reset()
                go('/')
              }}
            >
              ゲームを探す
              <ArrowRight size={17} />
            </button>
          </Empty>
        ) : (
          <Empty
            icon={<Search size={36} />}
            title="該当するゲームがありません"
            detail="別のキーワードやジャンルを試してください。"
          >
            <button
              className="secondary"
              onClick={() => {
                filter('all')
                reset()
              }}
            >
              絞り込みを解除
            </button>
          </Empty>
        )}
      </section>
    </main>
  )
}

export const statusText: Record<Project['status'], string> = {
  queued: '順番待ち',
  coding: '制作中',
  testing: '動作確認中',
  saving: '保存中',
  review: 'レビュー待ち',
  merged: '公開準備中',
  published: '公開済み',
  failed: '制作に失敗',
  closed: '公開見送り',
}

export function Mine({ config }: Pick<CommonProps, 'config'>) {
  const [items, setItems] = useState<Array<Project | { id: string; unavailable: true }> | null>(null)
  const [reload, bump] = useState(0)
  useEffect(() => {
    let closed = false
    let timer: number
    async function refresh() {
      const ids = userGames(config.mode)
      const rows = await Promise.all(
        ids.map(async (id) => {
          try {
            return await api.project(id)
          } catch {
            return { id, unavailable: true as const }
          }
        }),
      )
      if (closed) return
      setItems(rows)
      if (
        rows.some(
          (p) => 'status' in p && ['queued', 'coding', 'testing', 'saving', 'merged'].includes(p.status),
        )
      )
        timer = window.setTimeout(refresh, 3000)
    }
    void refresh()
    return () => {
      closed = true
      clearTimeout(timer)
    }
  }, [config.mode, reload])
  return (
    <main className="wrap standalone library">
      <div className="section-head">
        <h2>
          <Folder size={27} className="green" />
          マイゲーム
        </h2>
        <button className="secondary compact" onClick={() => go('/')}>
          <Sparkles size={15} />
          新しくつくる
        </button>
      </div>
      <p className="mine-note">このブラウザでつくったゲームです。制作中の作品もここから確認できます。</p>
      {items === null ? (
        <div className="skeleton" />
      ) : !items.length ? (
        <Empty
          icon={<Lightbulb size={40} />}
          title="最初のゲームをつくろう"
          detail="ホームにアイデアを入力すると、ここに作品が並びます。"
        >
          <button className="primary" onClick={() => go('/')}>
            アイデアを入力
            <ArrowRight size={18} />
          </button>
        </Empty>
      ) : (
        <div className="project-list">
          {items.map((item) => {
            if ('unavailable' in item)
              return (
                <button key={item.id} className="project-row" onClick={() => bump((v) => v + 1)}>
                  <CircleAlert />
                  読み込めませんでした。もう一度試す
                </button>
              )
            const v = item.versions[0]
            return (
              <button
                key={item.id}
                className="project-row"
                onClick={() =>
                  go(
                    v && ['review', 'closed', 'published', 'merged'].includes(item.status)
                      ? previewPath(item.id, v.sha)
                      : '/projects/' + item.id,
                  )
                }
              >
                <span className={'status ' + item.status}>{statusText[item.status]}</span>
                <span className="project-title">
                  <b>{v?.meta.title || item.idea || '制作中のゲーム'}</b>
                  <small>
                    {new Date(item.updatedAt).toLocaleString('ja-JP')}
                    {v && ' · v' + item.versions.length}
                  </small>
                </span>
                <ArrowRight size={20} />
              </button>
            )
          })}
        </div>
      )}
    </main>
  )
}
