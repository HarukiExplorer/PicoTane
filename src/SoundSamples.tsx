import { useEffect, useRef, useState } from 'react'
import {
  Check,
  Headphones,
  Pause,
  Play,
  Volume2,
  Waves,
  Orbit,
  Zap,
  Piano,
  Trees,
  Gamepad2,
} from 'lucide-react'
import { styles, type Cue, type Style, type Motion } from '../shared/audio'
import { preset, styleNames, chooseStyle } from '../shared/scores'
import { maxIdea } from '../shared/model'
import { PlayerAudio } from './audio'
import { load, persist } from './client'
import { Modal } from './ui'
import './sound-samples.css'

const themes = {
  ambient: [Orbit, '夜空の余韻'],
  synthwave: [Zap, 'ネオンの疾走'],
  bossa: [Trees, '木陰のリズム'],
  orchestral: [Piano, '冒険の序曲'],
  arcade: [Gamepad2, 'ピクセルの街'],
  aquatic: [Waves, '水のきらめき'],
} as const
const paths: Record<Motion, string> = {
  focus: 'その場で鳴る',
  pass: '頭上を通過',
  sweep: '左から右へ',
  rise: '上昇',
  fall: '下降',
  orbit: '周囲を旋回',
  approach: '接近',
  recede: '遠ざかる',
}
const labels: Record<Cue, string> = {
  collect: '取得',
  hit: '衝突',
  action: '操作',
  jump: 'ジャンプ',
  shoot: '発射',
  bounce: 'バウンド',
  win: 'クリア',
  lose: 'ゲーム終了',
}
const order: Cue[] = ['jump', 'shoot', 'collect', 'hit', 'action', 'bounce', 'win', 'lose']

export default function SoundSamples({
  close,
  idea,
  choose,
  ai,
}: {
  close: () => void
  idea: string
  choose: (value: string) => void
  ai: boolean
}) {
  const [style, setStyle] = useState<Style>(() => chooseStyle(idea))
  const [playing, setPlaying] = useState(false)
  const [spatial, setSpatial] = useState(() => load<boolean>('spatialEffects', true))
  const [failure, fail] = useState(false)
  const [silent, mute] = useState(() => load<boolean>('muted', false))
  const audio = useRef<PlayerAudio | null>(null)
  const current = useRef<Style | null>(null)
  const plan = preset(style)
  const text = idea
    .replace(
      /(?:^|\n)BGMは(?:アンビエント|シンセウェーブ|ボサノバ|オーケストラ|8ビット|アクア)。動きのある立体効果音をつけて。$/u,
      '',
    )
    .trimEnd()
  const next = (text ? text + '\n' : '') + 'BGMは' + styleNames[style] + '。動きのある立体効果音をつけて。'
  const levels = { music: 55, effects: 90, spatial, muted: silent }
  function stop() {
    audio.current?.dispose()
    audio.current = null
    current.current = null
    setPlaying(false)
  }
  useEffect(() => {
    function hide() {
      if (document.hidden) stop()
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      audio.current?.dispose()
    }
  }, [])
  function prepare(target: Style) {
    if (current.current !== target) stop()
    const player = (audio.current ??= new PlayerAudio())
    current.current = target
    try {
      player.arm(preset(target), levels)
      fail(false)
      return player
    } catch {
      stop()
      fail(true)
    }
  }
  function music(target: Style) {
    if (playing && style === target) return stop()
    setStyle(target)
    const player = prepare(target)
    if (player) {
      player.play()
      setPlaying(true)
    }
  }
  return (
    <Modal title="サウンドを試す" close={close}>
      <div className="sound-samples">
        <p className="samples-intro">
          {ai
            ? '好きな曲調を選ぶと、AIがゲームに合わせて作曲します。'
            : '曲を選んで、効果音を重ねてみよう。'}
        </p>
        {silent && (
          <button className="secondary full" onClick={() => mute(false)}>
            <Volume2 size={16} />
            試聴の音を出す
          </button>
        )}
        <section aria-label="BGMのサンプル" className="score-list">
          {styles.map((value) => {
            const [Icon, label] = themes[value]
            const active = style === value
            const live = playing && active
            return (
              <button
                key={value}
                className={'sample-score tone-' + value}
                aria-pressed={active}
                aria-label={styleNames[value] + (live ? 'を停止' : 'を試聴')}
                disabled={silent}
                onClick={() => music(value)}
              >
                <span className="sample-icon">
                  <Icon size={19} />
                </span>
                <span>
                  <b>{styleNames[value]}</b>
                  <small>{label}</small>
                </span>
                {live ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
              </button>
            )
          })}
        </section>
        <div className="sample-heading">
          <h3>効果音</h3>
          <button
            aria-pressed={spatial}
            aria-label="空間オーディオ"
            className="sample-toggle"
            onClick={() => {
              const value = !spatial
              setSpatial(value)
              persist('spatialEffects', value)
              audio.current?.levels({ ...levels, spatial: value })
            }}
          >
            <Headphones size={15} />
            空間オーディオ {spatial ? 'オン' : 'オフ'}
          </button>
        </div>
        <section aria-label="効果音のサンプル" className="cue-list">
          {order.map((name) => {
            const fx = plan.sfx.find((f) => f.name === name)!
            return (
              <button
                key={name}
                disabled={silent}
                aria-label={labels[name] + 'の効果音を試聴'}
                onClick={() => prepare(style)?.audition(name)}
              >
                <b>
                  <Volume2 size={13} />
                  {labels[name]}
                </b>
                <small>{spatial ? paths[fx.motion!] : '中央'}</small>
              </button>
            )
          })}
        </section>
        <div className="sample-note" role="status">
          {failure
            ? 'ブラウザで音を再生できませんでした。'
            : next.length > maxIdea
              ? 'アイデアを少し短くしてから追加してください。'
              : spatial
                ? 'ヘッドホンで音の動きを聴いてみよう。'
                : '効果音は中央から聴こえます。'}
        </div>
        <button
          className="primary full"
          disabled={next.length > maxIdea}
          onClick={() => {
            choose(next)
            close()
          }}
        >
          <Check size={18} />
          {styleNames[style]}をアイデアに追加
        </button>
      </div>
    </Modal>
  )
}
