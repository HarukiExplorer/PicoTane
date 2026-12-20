import { createRoot } from 'react-dom/client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowUpRight, CircleAlert } from 'lucide-react'
import '@fontsource-variable/space-grotesk'
import '@fontsource-variable/noto-sans-jp'
import './style.css'
import type { Author, Listing, SiteConfig } from '../shared/model'
import { gameIdPattern, platformRepo, projectPattern, shaPattern } from '../shared/model'
import { api, defaultAuthor, go, humanError, load, persist } from './client'
import { Home, Mine } from './Home'
import { PlayPage, Work } from './Studio'
import { Empty, Header } from './ui'
import Previews from './Previews'

function App() {
  const [config, setConfig] = useState<SiteConfig>({ mode: 'read-only', engine: 'template' })
  const [configured, setConfigured] = useState(false)
  const [path, setPath] = useState(location.pathname)
  const [query, setQuery] = useState('')
  const [games, setGames] = useState<Listing[] | null>(null)
  const [failure, setFailure] = useState('')
  const [author, setAuthor] = useState(() => load<Author>('author', defaultAuthor))
  const [likes, setLikes] = useState(() => load<string[]>('likes', []))
  const [toast, setToast] = useState('')
  const timer = useRef(0)
  const generation = useRef(0)
  const notify = useCallback((message: string) => {
    setToast(message)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setToast(''), 3200)
  }, [])
  const refresh = useCallback(() => {
    const seq = ++generation.current
    setFailure('')
    void api
      .catalog()
      .then((entries) => {
        if (seq === generation.current) setGames(entries)
      })
      .catch((e) => {
        if (seq === generation.current) setFailure(humanError(e))
      })
  }, [])
  useEffect(() => {
    void api
      .config()
      .then(setConfig)
      .catch(() => notify('制作サーバーと通信できません'))
      .finally(() => setConfigured(true))
    const onPath = () => {
      setPath(location.pathname)
      if (location.pathname !== '/' && location.pathname !== '/favorites') setQuery('')
    }
    window.addEventListener('popstate', onPath)
    return () => window.removeEventListener('popstate', onPath)
  }, [notify])
  const needsGallery = path === '/' || path === '/favorites' || path.startsWith('/play/')
  useEffect(() => {
    if (!needsGallery) return
    refresh()
    const show = () => {
      if (!document.hidden) refresh()
    }
    document.addEventListener('visibilitychange', show)
    return () => document.removeEventListener('visibilitychange', show)
  }, [needsGallery, refresh])
  function search(value: string) {
    if (value && !['/', '/favorites'].includes(path)) go('/')
    setQuery(value)
  }
  function toggleLike(id: string) {
    const enabled = likes.includes(id)
    const next = enabled ? likes.filter((i) => i !== id) : [id, ...likes]
    setLikes(next)
    if (!persist('likes', next)) notify('このブラウザではお気に入りを保存できません')
    else notify(enabled ? 'お気に入りから外しました' : 'お気に入りに追加しました')
  }
  const common = { author, likes, config, notify, toggleLike }
  const [, route, id, sha, extra] = path.split('/')
  let page
  if (path === '/' || path === '/favorites')
    page = (
      <Home
        key={path}
        {...common}
        path={path}
        games={games}
        query={query}
        reset={() => search('')}
        retry={refresh}
        error={failure}
      />
    )
  else if (path === '/previews' || path === '/previews/saved') {
    const saved = path === '/previews/saved' || config.mode === 'local'
    page = !configured ? (
      <main className="loading">読み込み中…</main>
    ) : config.mode === 'read-only' ? (
      <main className="wrap">
        <Empty title="試遊室は制作モードで利用できます">
          <button className="secondary" onClick={() => go('/')}>
            ゲーム広場に戻る
          </button>
        </Empty>
      </main>
    ) : (
      <Previews key={path} mode={config.mode} notify={notify} saved={saved} />
    )
  } else if (path === '/mine') page = <Mine config={config} />
  else if (route === 'projects' && projectPattern.test(id) && !sha)
    page = <Work key={id} id={id} config={config} notify={notify} />
  else if (
    !extra &&
    id &&
    ((route === 'play' && gameIdPattern.test(id) && !sha) ||
      (route === 'preview' && projectPattern.test(id) && shaPattern.test(sha)))
  )
    page = (
      <PlayPage
        key={path}
        id={id}
        sha={sha}
        games={games}
        refresh={refresh}
        catalogError={failure}
        {...common}
      />
    )
  else
    page = (
      <main className="wrap">
        <Empty icon={<CircleAlert />} title="ページが見つかりません">
          <button className="primary" onClick={() => go('/')}>
            ホームに戻る
          </button>
        </Empty>
      </main>
    )
  return (
    <>
      <Header
        path={path}
        query={query}
        search={search}
        notify={notify}
        author={author}
        update={(a) => {
          persist('author', a)
          setAuthor(a)
        }}
        config={config}
      />
      {page}
      <footer className="wrap">
        <span>
          <img alt="" src="/seed.svg" width="24" height="24" />
          PicoTane
        </span>
        <a href={'https://github.com/' + platformRepo} rel="noreferrer" target="_blank">
          GitHub
          <ArrowUpRight size={15} />
        </a>
      </footer>
      <div role="status" className={'toast' + (toast ? ' visible' : '')}>
        {toast}
      </div>
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
