import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import {
  ArrowLeft,
  ChevronDown,
  CircleHelp,
  Folder,
  Gamepad2,
  Heart,
  Home,
  LibraryBig,
  Lightbulb,
  Search,
  Share2,
  UserRoundPen,
  X,
} from 'lucide-react'
import { maxName } from '../shared/model'
import type { Author, SiteConfig } from '../shared/model'
import { go, type Notify } from './client'

const faces = [
  ['#b397fc', '#393053', '#1d1930', '#ffd081'],
  ['#8fcce8', '#fff4d3', '#413149', '#e47b39'],
  ['#ffc094', '#884633', '#391f37', '#ffd692'],
  ['#5bd6b4', '#1c6352', '#102346', '#93f1ac'],
  ['#fca9cd', '#fbf1ec', '#32244a', '#ff8079'],
  ['#fee285', '#644488', '#281942', '#ffb0ad'],
  ['#86b8f6', '#263956', '#131623', '#77f0f6'],
  ['#ff9183', '#f8c452', '#52293e', '#fffad5'],
]
export function Avatar({ index, size = 36 }: { index: number; size?: number }) {
  const [base, fur, ink, accent] = faces[index] ?? faces[0]
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      shapeRendering="crispEdges"
      className="avatar"
      aria-hidden="true"
    >
      <path fill={base} d="M0 0h24v24H0z" />
      <path fill={ink} d="M4 6h2V4h2v2h2v2h4V6h2V4h2v2h2v6h2v7h-2v2h-2v3H6v-3H4v-2H2v-7h2Z" />
      <path fill={fur} d="M5 8h2V7h1v2h2v1h4V9h2V7h1v1h2v5h1v5h-2v2h-2v4H8v-4H6v-2H4v-5h1Z" />
      <path fill={accent} d="M6 8h1v2H6Zm11 0h1v2h-1ZM7 13h2v3H7Zm8 0h2v3h-2Zm-4 4h2v1h-2Z" />
      <path fill="#ff8f96" d="M5 16h2v1H5Zm12 0h2v1h-2Z" />
      <path fill="#fff" d="M7 13h1v1H7Zm8 0h1v1h-1Z" />
    </svg>
  )
}
export function Star({ size = 25, className = '' }: { size?: number; className?: string }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 13 13"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <path fill="currentColor" d="M6 0h1v3h1v2h2v1h3v1h-3v1H8v2H7v3H6v-3H5V8H3V7H0V6h3V5h2V3h1Z" />
    </svg>
  )
}
export function ArcadeIcon() {
  return (
    <svg
      className="arcade-icon"
      width="31"
      height="27"
      viewBox="0 0 24 20"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <path
        fill="currentColor"
        d="M5 2h5v1h4V2h5v2h2v3h1v4h1v6h-2v1h-3v-1h-1v-2h-2v-1H9v1H7v2H6v1H3v-1H1v-6h1V7h1V4h2Z"
      />
      <path fill="#15151b" d="M6 6h2v2h2v2H8v2H6v-2H4V8h2Zm10 0h2v2h-2Zm2 3h2v2h-2Zm-4 0h2v2h-2Z" />
    </svg>
  )
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const box = dialog.current!
    box.showModal()
    const prior = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      box.close()
      document.body.style.overflow = prior
    }
  }, [])
  return (
    <dialog
      ref={dialog}
      className="dialog"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === dialog.current) close()
      }}
    >
      <div className="dialog-body">
        <div className="dialog-head">
          <h2>{title}</h2>
          <button className="square" aria-label="閉じる" onClick={close}>
            <X size={21} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function Like({ on, toggle }: { on: boolean; toggle: () => void }) {
  return (
    <button
      className={'like square' + (on ? ' liked' : '')}
      aria-pressed={on}
      aria-label={on ? 'お気に入りから外す' : 'お気に入りに追加'}
      title={on ? 'お気に入りから外す' : 'お気に入りに追加'}
      onClick={toggle}
    >
      <Heart size={20} fill={on ? 'currentColor' : 'none'} />
    </button>
  )
}
export function Back({ to = '/', label = 'ゲーム広場に戻る' }: { to?: string; label?: string }) {
  return (
    <button className="back" onClick={() => go(to)}>
      <ArrowLeft size={17} />
      {label}
    </button>
  )
}
export function Empty({
  icon,
  title,
  detail,
  children,
}: {
  icon?: ReactNode
  title: string
  detail?: string
  children?: ReactNode
}) {
  return (
    <div className="empty">
      {icon || <Gamepad2 size={40} />}
      <h3>{title}</h3>
      {detail && <p>{detail}</p>}
      {children}
    </div>
  )
}

type ProfileProps = { author: Author; save: (author: Author) => void; close: () => void }
function Profile({ author, save, close }: ProfileProps) {
  const [name, setName] = useState(author.name)
  const [avatar, setAvatar] = useState(author.avatar)
  const valid = name.trim().length > 0 && !/[\p{Cc}\p{Cf}]/u.test(name)
  function submit(e: FormEvent) {
    e.preventDefault()
    if (valid) save({ name: name.trim(), avatar })
  }
  return (
    <Modal title="プロフィールを編集" close={close}>
      <form onSubmit={submit}>
        <label htmlFor="author">プレイヤー名</label>
        <input
          className="field"
          autoComplete="nickname"
          id="author"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={maxName}
        />
        <span className="field-label">アイコン</span>
        <div className="avatar-list">
          {faces.map((_, i) => (
            <button
              key={i}
              type="button"
              aria-label={'アイコン ' + (i + 1)}
              aria-pressed={avatar === i}
              onClick={() => setAvatar(i)}
            >
              <Avatar index={i} size={42} />
            </button>
          ))}
        </div>
        <p className="muted">
          このブラウザに保存します。これからつくる作品に名前とアイコンが表示されます。
        </p>
        <button type="submit" className="primary full" disabled={!valid}>
          保存する
        </button>
      </form>
    </Modal>
  )
}

function Help({ config, close }: { config: SiteConfig; close: () => void }) {
  const local = config.mode === 'local'
  return (
    <Modal title="PicoTaneの使い方" close={close}>
      <ol className="guide">
        <li>
          <Lightbulb />
          <div>
            <b>アイデアを入力</b>
            <p>「宇宙で星を集めるゲーム」のように、主人公と遊び方を書いてみましょう。</p>
          </div>
        </li>
        <li>
          <Gamepad2 />
          <div>
            <b>遊んでみて、調整する</b>
            <p>
              マイゲームから作品を開いて修正できます。試遊画面で「この版を保存」を選ぶと、試遊室から同じ版を開けます。
              {config.mode === 'live' && ' GitHubでレビュー中の作品も試遊室に並びます。'}
            </p>
          </div>
        </li>
        <li>
          <Share2 />
          <div>
            <b>レビューを経て公開</b>
            <p>
              {local
                ? 'ローカル版の「承認して公開」で、このパソコンのゲーム広場に追加します。GitHubには送信しません。'
                : 'GitHubのプルリクエストが承認され、mainにマージされるとゲーム広場に並びます。'}
            </p>
          </div>
        </li>
      </ol>
      <div className="notice">
        {config.engine === 'template'
          ? 'テンプレート試作モードです。入力に合うサンプルを使い、色や速さを調整します。AIは呼び出しません。'
          : 'アイデアはAIに送信されます。個人情報や秘密の情報を含めないでください。'}{' '}
        制作履歴とお気に入りはこのブラウザに保存します。
      </div>
      <button className="primary full" onClick={close}>
        閉じる
      </button>
    </Modal>
  )
}

export function Header({
  path,
  author,
  update,
  query,
  search,
  config,
  notify,
}: {
  path: string
  author: Author
  update: (a: Author) => void
  query: string
  search: (v: string) => void
  config: SiteConfig
  notify: Notify
}) {
  const [menu, setMenu] = useState<'help' | 'edit' | 'profile' | ''>('')
  const [mobileSearch, setMobileSearch] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const userMenu = useRef<HTMLDivElement>(null)
  useEffect(() => {
    function outside(e: PointerEvent) {
      if (menu === 'profile' && !userMenu.current?.contains(e.target as Node)) setMenu('')
    }
    function keys(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setMenu('')
        setMobileSearch(false)
      }
      if (
        e.key === '/' &&
        !e.ctrlKey &&
        !e.altKey &&
        !menu &&
        !/INPUT|TEXTAREA/.test((e.target as Element).tagName)
      ) {
        e.preventDefault()
        setMobileSearch(true)
        requestAnimationFrame(() => input.current?.focus())
      }
    }
    document.addEventListener('pointerdown', outside)
    window.addEventListener('keydown', keys)
    return () => {
      document.removeEventListener('pointerdown', outside)
      window.removeEventListener('keydown', keys)
    }
  }, [menu])
  function nav(to: string) {
    search('')
    setMenu('')
    setMobileSearch(false)
    go(to)
  }
  const tabs = [
    ['/', 'ホーム', Home],
    ['/mine', 'マイゲーム', Folder],
    ['/previews', '試遊室', Gamepad2],
    ['/favorites', 'お気に入り', Heart],
  ] as const
  return (
    <>
      <header className="header">
        <div className="wrap header-inner">
          <button className="logo" onClick={() => nav('/')} aria-label="PicoTane ホーム">
            <img width="40" height="40" src="/seed.svg" alt="" />
            PicoTane
          </button>
          <nav aria-label="メニュー" className={config.mode === 'read-only' ? '' : 'with-trials'}>
            {tabs.map(([to, label, Icon]) => {
              if (to === '/previews' && config.mode === 'read-only') return null
              const active =
                to === path ||
                (to === '/mine' && path.startsWith('/projects/')) ||
                (to === '/previews' && (path === '/previews/saved' || path.startsWith('/preview/')))
              return (
                <button key={to} aria-current={active ? 'page' : undefined} onClick={() => nav(to)}>
                  <Icon size={18} strokeWidth={2.1} />
                  {label}
                </button>
              )
            })}
          </nav>
          <div className="header-right">
            <div className={'search' + (mobileSearch ? ' open' : '')}>
              <Search size={18} />
              <input
                ref={input}
                type="text"
                aria-label="ゲームを検索"
                placeholder="ゲームを検索"
                autoComplete="off"
                value={query}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    search('')
                    input.current?.blur()
                  }
                  if (e.key === 'Enter') {
                    setMobileSearch(false)
                    document.getElementById('library')?.scrollIntoView({ behavior: 'smooth' })
                  }
                }}
                onChange={(e) => search(e.target.value)}
              />
              {query ? (
                <button
                  className="clear-search"
                  aria-label="検索をクリア"
                  onClick={() => {
                    search('')
                    input.current?.focus()
                  }}
                >
                  <X size={16} />
                </button>
              ) : (
                <kbd>/</kbd>
              )}
              <button className="mobile-only" onClick={() => setMobileSearch(false)}>
                閉じる
              </button>
            </div>
            <button
              className="mobile-only square"
              aria-label="検索"
              onClick={() => {
                setMobileSearch(true)
                requestAnimationFrame(() => input.current?.focus())
              }}
            >
              <Search size={22} />
            </button>
            <button
              className="square help"
              aria-label="使い方"
              title="使い方"
              onClick={() => setMenu('help')}
            >
              <CircleHelp size={22} />
            </button>
            <div className="account" ref={userMenu}>
              <button
                className="profile-toggle"
                aria-label="プロフィール"
                aria-expanded={menu === 'profile'}
                onClick={() => setMenu(menu === 'profile' ? '' : 'profile')}
              >
                <Avatar index={author.avatar} size={36} />
                <ChevronDown size={15} />
              </button>
              {menu === 'profile' && (
                <div className="pop account-menu">
                  <div className="account-name">
                    <Avatar index={author.avatar} />
                    <div>
                      <b>{author.name}</b>
                      <span>{config.mode === 'local' ? 'ローカル環境' : 'このブラウザ'}</span>
                    </div>
                  </div>
                  <button onClick={() => setMenu('edit')}>
                    <UserRoundPen />
                    プロフィールを編集
                  </button>
                  <button onClick={() => nav('/mine')}>
                    <LibraryBig />
                    マイゲーム
                  </button>
                  <button onClick={() => setMenu('help')}>
                    <CircleHelp />
                    使い方
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>
      {menu === 'edit' && (
        <Profile
          author={author}
          save={(a) => {
            update(a)
            notify('プロフィールを保存しました')
            setMenu('')
          }}
          close={() => setMenu('')}
        />
      )}
      {menu === 'help' && <Help config={config} close={() => setMenu('')} />}
    </>
  )
}
