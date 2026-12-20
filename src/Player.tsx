import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Headphones,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { styles, type Cue, type Style, type AudioPlan } from '../shared/audio'
import { preset, styleNames } from '../shared/scores'
import type { Listing } from '../shared/model'
import { gameHeader, maxCodeBytes } from '../shared/model'
import { PlayerAudio } from './audio'
import { load, persist, recordPlay } from './client'

const cueNames: Record<Cue, string> = {
  action: '操作',
  jump: 'ジャンプ',
  collect: '取得',
  hit: '衝突',
  shoot: '発射',
  bounce: '跳ね返り',
  win: 'クリア',
  lose: 'ゲームオーバー',
}

type State = 'cover' | 'loading' | 'playing' | 'paused' | 'finished' | 'broken'
export default function Player({ game, preview = false }: { game: Listing; preview?: boolean }) {
  const [status, setStatus] = useState<State>('cover')
  const [source, setSource] = useState('')
  const [round, setRound] = useState(0)
  const [points, setPoints] = useState(0)
  const [won, setWon] = useState(false)
  const record = preview ? 'preview-best:' + game.id + ':' + game.revision : 'best:' + game.id
  const [best, setBest] = useState(() => load(record, 0))
  const [muted, setMuted] = useState(() => load('muted', false))
  const [full, setFull] = useState(false)
  const shell = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const port = useRef<MessagePort | null>(null)
  const [audio] = useState(() => new PlayerAudio())
  const [levels, setLevels] = useState(() => ({
    music: load<number>('musicVolume', 55),
    effects: load<number>('effectsVolume', 90),
    spatial: load<boolean>('spatialEffects', true),
  }))
  const [showLevels, setShowLevels] = useState(false)
  const [listening, setListening] = useState(false)
  const [arrangement, setArrangement] = useState<Style | ''>('')
  function scoreFor(value: Style | ''): AudioPlan | undefined {
    if (!value) return game.audio
    const score = preset(value)
    if (game.id === 'beat-bunny' && score.bgm) score.bgm.bpm = 125
    return score
  }
  const plan = scoreFor(arrangement)
  function selectSound(value: Style | '') {
    if (state.current === 'cover') stopPreview()
    audio.changeScore(value ? game.id : undefined)
    setArrangement(value)
    if (state.current === 'playing' || state.current === 'paused') {
      try {
        audio.arm(scoreFor(value), { ...levels, muted })
      } catch {
        setMuted(true)
      }
    }
  }
  const loader = useRef<AbortController | null>(null)
  const state = useRef<State>('cover')
  const timer = useRef(0)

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
    audio.stop()
  }, [audio])
  const pause = useCallback(() => {
    const paused = state.current === 'playing'
    if (!paused && state.current !== 'paused') return
    port.current?.postMessage({ type: 'pause', paused })
    audio.pause(paused)
    change(paused ? 'paused' : 'playing')
    if (!paused) frame.current?.focus()
  }, [audio, change])
  function arm(silent: boolean) {
    try {
      audio.arm(plan, { ...levels, muted: silent })
    } catch {
      // A blocked audio device should never prevent play.
      setMuted(true)
    }
  }
  function stopPreview() {
    audio.stop()
    setListening(false)
  }
  function previewMusic() {
    if (listening) return stopPreview()
    arm(false)
    audio.play()
    setListening(true)
  }
  function adjust(bus: 'music' | 'effects', value: number) {
    const next = { ...levels, [bus]: value }
    setLevels(next)
    persist(bus + 'Volume', value)
    audio.levels({ ...next, muted })
  }
  const fail = useCallback(() => {
    stop()
    change('broken')
  }, [stop, change])
  async function start() {
    stop()
    arm(muted)
    setShowLevels(false)
    setListening(false)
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
      if (new TextEncoder().encode(code).length > maxCodeBytes || !gameHeader.test(code)) throw new Error()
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
        audio.play()
        frame.current?.focus({ preventScroll: true })
        if (!preview) recordPlay(game.id)
      }
      setPoints(data.score)
      if (state.current === 'playing') audio.frame(data.sounds)
      if (data.over) {
        audio.finish(data.won)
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
      if (document.hidden && state.current === 'cover') {
        audio.stop()
        setListening(false)
      }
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
  }, [audio, pause, full])
  useEffect(
    () => () => {
      stop()
      audio.dispose()
    },
    [audio, stop],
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
  const buses: ('music' | 'effects')[] = plan?.bgm ? ['music', 'effects'] : ['effects']
  const hasScore = plan && (plan.bgm || plan.sfx.length > 0)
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
            aria-label="音量調整"
            aria-expanded={showLevels}
            title={hasScore && status === 'cover' ? '音量調整・試聴' : '音量調整'}
            onClick={() => {
              if (showLevels && status === 'cover') stopPreview()
              setShowLevels((value) => !value)
            }}
          >
            <SlidersHorizontal size={18} />
          </button>
          <button
            className="square"
            aria-label={muted ? '音を出す' : 'ミュート'}
            onClick={() => {
              const next = !muted
              persist('muted', next)
              setMuted(next)
              if (state.current !== 'cover') arm(next)
              else if (next) stopPreview()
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
      {showLevels && (
        <div className="mix-panel" role="group" aria-label="音量の設定">
          {!game.audio && (
            <label className="arrangement">
              <span>サウンド</span>
              <select
                aria-label="サウンドアレンジ"
                value={arrangement}
                disabled={status === 'loading'}
                onChange={(e) => selectSound(e.currentTarget.value as Style | '')}
              >
                <option value="">作品の音（標準）</option>
                {styles.map((style) => (
                  <option value={style} key={style}>
                    {styleNames[style]}
                  </option>
                ))}
              </select>
            </label>
          )}
          {buses.map((bus) => (
            <label key={bus}>
              <span>{bus === 'music' ? 'BGM' : '効果音'}</span>
              <input
                aria-label={bus === 'music' ? 'BGMの音量' : '効果音の音量'}
                type="range"
                min={0}
                max={100}
                step={5}
                value={levels[bus]}
                onChange={(event) => adjust(bus, Number(event.currentTarget.value))}
              />
              <output>{levels[bus]}%</output>
            </label>
          ))}
          {plan?.version === 2 && plan.sfx.length > 0 && (
            <div className="spatial-choice">
              <button
                aria-pressed={levels.spatial}
                aria-label="空間オーディオ"
                onClick={() => {
                  const next = { ...levels, spatial: !levels.spatial }
                  setLevels(next)
                  persist('spatialEffects', next.spatial)
                  audio.levels({ ...next, muted })
                }}
              >
                <Headphones size={16} />
                空間オーディオ<span>{levels.spatial ? 'オン' : 'オフ'}</span>
              </button>
              <span>{levels.spatial ? 'ヘッドホン推奨' : '効果音を中央で再生'}</span>
            </div>
          )}
          {status === 'cover' && plan && hasScore && (
            <div className="auditions">
              {plan.bgm && (
                <button disabled={muted} onClick={previewMusic} aria-pressed={listening}>
                  {listening ? <Pause size={14} /> : <Play size={14} />}
                  {listening ? 'BGMを停止' : 'BGMを試聴'}
                </button>
              )}
              {plan.sfx.map(({ name }) => (
                <button
                  key={name}
                  disabled={muted}
                  aria-label={cueNames[name] + 'の効果音を試聴'}
                  onClick={() => {
                    arm(false)
                    audio.audition(name)
                  }}
                >
                  <Volume2 size={14} />
                  {cueNames[name]}
                </button>
              ))}
              {muted && <span>ミュート中</span>}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
