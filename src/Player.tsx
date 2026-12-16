import { useCallback, useEffect, useRef, useState } from 'react'
import { Maximize, Minimize, Pause, Play, RotateCcw, Trophy, Volume2, VolumeX } from 'lucide-react'
import type { Listing } from '../shared/model'
import { maxCodeBytes } from '../shared/model'
import { load, persist, recordPlay } from './client'

type State = 'cover' | 'loading' | 'playing' | 'paused' | 'finished' | 'broken'
export default function Player({ game }: { game: Listing }) {
  const [status, setStatus] = useState<State>('cover')
  const [source, setSource] = useState('')
  const [round, setRound] = useState(0)
  const [points, setPoints] = useState(0)
  const [won, setWon] = useState(false)
  const record = 'best:' + game.id
  const [best, setBest] = useState(() => load(record, 0))
  const [muted, setMuted] = useState(() => load('muted', false))
  const [full, setFull] = useState(false)
  const shell = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const port = useRef<MessagePort | null>(null)
  const audio = useRef<AudioContext | null>(null)
  const soundOn = useRef(!muted)
  const loader = useRef<AbortController | null>(null)
  const state = useRef<State>('cover')
  const timer = useRef(0)
  const lastSound = useRef(0)

  const change = useCallback((s: State) => {
    state.current = s
    setStatus(s)
  }, [])
  const stop = useCallback(() => {
    loader.current?.abort()
    clearTimeout(timer.current)
    port.current?.postMessage({ type: 'stop' })
    port.current?.close()
    port.current = null
  }, [])
  const pause = useCallback(() => {
    const paused = state.current === 'playing'
    if (!paused && state.current !== 'paused') return
    port.current?.postMessage({ type: 'pause', paused })
    change(paused ? 'paused' : 'playing')
    if (!paused) frame.current?.focus()
  }, [change])
  function unlock() {
    try {
      if (!audio.current) audio.current = new AudioContext()
      void audio.current.resume()
    } catch {
      soundOn.current = false
      setMuted(true)
    }
  }
  function tone(freq: number, seconds: number) {
    const ac = audio.current
    if (!ac || !soundOn.current || ac.currentTime - lastSound.current < 0.035) return
    const osc = ac.createOscillator(),
      gain = ac.createGain()
    lastSound.current = ac.currentTime
    osc.type = 'triangle'
    osc.frequency.value = freq
    gain.gain.setValueAtTime(0.085, ac.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + seconds)
    osc.connect(gain)
    gain.connect(ac.destination)
    osc.start()
    osc.stop(ac.currentTime + seconds)
  }
  const fail = useCallback(() => {
    stop()
    change('broken')
  }, [stop, change])
  async function start() {
    stop()
    if (soundOn.current) unlock()
    change('loading')
    setPoints(0)
    setWon(false)
    const abort = new AbortController()
    loader.current = abort
    timer.current = window.setTimeout(fail, 18000)
    try {
      const response = await fetch(game.source, {
        signal: abort.signal,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      })
      if (!response.ok) throw new Error()
      const code = await response.text()
      if (
        new TextEncoder().encode(code).length > maxCodeBytes ||
        !/^\s*function\s+createGame\s*\(/.test(code)
      )
        throw new Error()
      if (abort.signal.aborted) return
      setSource(code)
      setRound((r) => r + 1)
    } catch {
      if (!abort.signal.aborted) fail()
    }
  }
  function mount() {
    const win = frame.current?.contentWindow
    if (!win || state.current !== 'loading' || !source) return
    const { port1, port2 } = new MessageChannel()
    port.current = port1
    port1.onmessage = ({ data }) => {
      if (data.type === 'error') {
        fail()
        return
      }
      if (data.type === 'pause') {
        pause()
        return
      }
      if (data.type !== 'frame') return
      if (state.current === 'loading') {
        clearTimeout(timer.current)
        change('playing')
        frame.current?.focus({ preventScroll: true })
        recordPlay(game.id)
      }
      setPoints(data.score)
      if (data.sound && state.current === 'playing') tone(data.sound[0], data.sound[1])
      if (data.over) {
        setWon(data.won)
        setBest((b) => {
          const top = Math.max(b, data.score)
          persist(record, top)
          return top
        })
        change('finished')
      }
    }
    win.postMessage({ type: 'mount', code: source }, '*', [port2])
  }
  useEffect(() => {
    function hide() {
      if (document.hidden && state.current === 'playing') pause()
    }
    function keys(event: KeyboardEvent) {
      if (
        document.querySelector('dialog[open]') ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        /INPUT|TEXTAREA|SELECT/.test((event.target as HTMLElement)?.tagName)
      )
        return
      const down = event.type === 'keydown'
      if (down && event.code === 'Escape' && full && !document.fullscreenElement) {
        setFull(false)
        return
      }
      if (down && (event.code === 'Escape' || event.code === 'KeyP') && !event.repeat) {
        pause()
        return
      }
      if (state.current !== 'playing') return
      if (event.code === 'Space' || event.code.startsWith('Arrow')) event.preventDefault()
      port.current?.postMessage({ type: 'key', code: event.code, down })
    }
    const fullChange = () => setFull(document.fullscreenElement === shell.current)
    document.addEventListener('visibilitychange', hide)
    document.addEventListener('fullscreenchange', fullChange)
    window.addEventListener('keydown', keys)
    window.addEventListener('keyup', keys)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      document.removeEventListener('fullscreenchange', fullChange)
      window.removeEventListener('keydown', keys)
      window.removeEventListener('keyup', keys)
    }
  }, [pause, full])
  useEffect(
    () => () => {
      stop()
      void audio.current?.close()
    },
    [stop],
  )
  async function fullscreen() {
    if (document.fullscreenElement) {
      await document.exitFullscreen()
      return
    }
    if (full) {
      setFull(false)
      return
    }
    try {
      await shell.current!.requestFullscreen()
    } catch {
      setFull(true)
    }
  }
  const running = status === 'playing' || status === 'paused'
  return (
    <div className={'player' + (full ? ' full-player' : '')} ref={shell}>
      <div className="screen">
        {source && status !== 'broken' && (
          <iframe
            className="game-frame"
            key={round}
            title={game.title + ' のゲーム画面'}
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            ref={frame}
            src="/runner.html"
            onLoad={mount}
          />
        )}
        {status !== 'playing' && (
          <div className={'game-overlay ' + status}>
            {status === 'cover' && <img src={game.cover} alt="" />}
            {status === 'loading' ? (
              <span role="status">ゲームを準備中…</span>
            ) : (
              <>
                {status === 'paused' && <b>一時停止</b>}
                {status === 'finished' && (
                  <>
                    <b>{won ? 'クリア！' : 'ゲームオーバー'}</b>
                    <span>{points.toLocaleString()} 点</span>
                  </>
                )}
                {status === 'broken' && (
                  <>
                    <b>ゲームを起動できませんでした</b>
                    <span>再読み込みするか、別の版で試してください。</span>
                  </>
                )}
                <button
                  className="primary play-button"
                  onClick={status === 'paused' ? pause : () => void start()}
                >
                  {status === 'cover' || status === 'paused' ? (
                    <Play size={20} fill="currentColor" />
                  ) : (
                    <RotateCcw size={19} />
                  )}
                  {status === 'cover' ? 'プレイする' : status === 'paused' ? '再開する' : 'もう一度'}
                </button>
              </>
            )}
          </div>
        )}
      </div>
      <div className="controls">
        <span className="score">
          スコア <b>{points.toLocaleString()}</b>
        </span>
        <span className="best" title="ベストスコア">
          <Trophy size={16} />
          {best.toLocaleString()}
        </span>
        <div className="player-buttons">
          <button
            disabled={!running}
            className="square"
            aria-label={status === 'paused' ? '再開' : '一時停止'}
            onClick={pause}
          >
            {status === 'paused' ? <Play size={19} /> : <Pause size={19} />}
          </button>
          <button
            className="square"
            aria-label="リスタート"
            disabled={status === 'loading' || status === 'cover'}
            onClick={() => void start()}
          >
            <RotateCcw size={18} />
          </button>
          <button
            className="square"
            aria-label={muted ? '音を出す' : 'ミュート'}
            onClick={() => {
              if (muted) unlock()
              soundOn.current = muted
              persist('muted', !muted)
              setMuted(!muted)
            }}
          >
            {muted ? <VolumeX size={20} /> : <Volume2 size={20} />}
          </button>
          <button
            className="square"
            aria-label={full ? '全画面を解除' : '全画面'}
            onClick={() => void fullscreen()}
          >
            {full ? <Minimize size={19} /> : <Maximize size={19} />}
          </button>
        </div>
      </div>
    </div>
  )
}
