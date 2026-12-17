import { isAudioPlan, isCue, type AudioPlan, type Cue, type Motion } from '../shared/audio'
import { sampleRate, type SoundBank } from '../shared/synth'
import { remixTones } from '../shared/scores'
import { createStage } from '../shared/spatial'

export interface Levels {
  music: number
  effects: number
  muted: boolean
  spatial: boolean
}

type SoundSource = AudioBufferSourceNode | OscillatorNode
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value))

// One mixer per player. No requests or Web Audio nodes until the user plays.
export class PlayerAudio {
  private context?: AudioContext
  private music?: GainNode
  private effects?: GainNode
  private loop?: AudioBufferSourceNode
  private track?: AudioBuffer
  private clips = new Map<Cue, AudioBuffer>()
  private active = new Set<SoundSource>()
  private worker?: Worker
  private loaded = false
  private pending?: { name: Cue; x?: number; y?: number }
  private motions = new Map<Cue, Motion>()
  private stage?: ReturnType<typeof createStage>
  private spatial = true
  private variation = 0
  private arrangement?: string
  private playing = false
  private paused = false
  private muted = true
  private tokens = 4
  private last = 0

  arm(plan: AudioPlan | undefined, levels: Levels) {
    if (!this.context && !levels.muted) {
      this.context = new AudioContext()
      this.music = this.context.createGain()
      this.effects = this.context.createGain()
      const limiter = this.context.createDynamicsCompressor()
      limiter.threshold.value = -3
      limiter.knee.value = 2
      limiter.ratio.value = 16
      limiter.attack.value = 0.002
      limiter.release.value = 0.09
      this.music.connect(limiter)
      this.effects.connect(limiter)
      limiter.connect(this.context.destination)
    }
    this.levels(levels)
    const ac = this.context
    if (!ac) return
    if (!this.paused) void ac.resume().catch(() => {})
    if (!this.loaded && !this.worker && isAudioPlan(plan)) {
      for (const fx of plan.sfx) if (fx.motion) this.motions.set(fx.name, fx.motion)
      const worker = new Worker(new URL('./sound.worker.ts', import.meta.url), { type: 'module' })
      this.worker = worker
      const release = () => {
        worker.terminate()
        if (this.worker === worker) this.worker = undefined
      }
      worker.onerror = release
      worker.onmessage = ({ data }: MessageEvent<SoundBank>) => {
        if (this.worker !== worker || ac.state === 'closed') return
        release()
        const buffer = (pcm: Float32Array, right?: Float32Array) => {
          const clip = ac.createBuffer(right ? 2 : 1, pcm.length, sampleRate)
          clip.getChannelData(0).set(pcm)
          if (right) clip.getChannelData(1).set(right)
          return clip
        }
        if (data.music) this.track = buffer(data.music, data.right)
        for (const [key, value] of Object.entries(data.effects))
          if (isCue(key)) this.clips.set(key, buffer(value))
        this.loaded = true
        this.startLoop()
        if (this.pending) this.cue(this.pending.name, this.pending.x, this.pending.y)
        this.pending = undefined
      }
      worker.postMessage(plan)
    }
    this.startLoop()
  }

  levels(levels: Levels) {
    this.muted = levels.muted
    this.spatial = levels.spatial
    if (!this.spatial || this.muted) this.clearRoom()
    const ac = this.context
    if (!ac || !this.music || !this.effects) return
    const level = (v: number) => (this.muted || !Number.isFinite(v) ? 0 : clamp(v, 0, 100) / 100)
    // Leave headroom for spatial filter peaks and overlapping reflections.
    for (const [gain, value] of [
      [this.music.gain, level(levels.music)],
      [this.effects.gain, level(levels.effects) * 0.38],
    ] as const) {
      gain.cancelScheduledValues(ac.currentTime)
      if (!this.playing || this.paused) gain.setValueAtTime(value, ac.currentTime)
      else gain.setTargetAtTime(value, ac.currentTime, 0.008)
    }
  }

  private startLoop() {
    if (!this.playing || this.paused || this.loop || !this.context || !this.track || !this.music) return
    const loop = this.context.createBufferSource()
    loop.buffer = this.track
    loop.loop = true
    loop.connect(this.music)
    loop.start()
    this.loop = loop
  }

  play() {
    this.playing = true
    this.startLoop()
  }

  pause(value: boolean) {
    this.paused = value
    const ac = this.context
    if (!ac) return
    if (value) void ac.suspend().catch(() => {})
    else {
      void ac.resume().catch(() => {})
      this.startLoop()
    }
  }

  private startEffect(source: SoundSource, release?: () => void) {
    this.active.add(source)
    source.onended = () => {
      this.active.delete(source)
      source.disconnect()
      release?.()
    }
    source.start()
  }

  private clearRoom() {
    this.stage?.close()
    this.stage = undefined
  }
  private cue(name: Cue, x?: number, y?: number, vary = false) {
    const clip = this.clips.get(name)
    if (!clip || !this.context || !this.effects || this.muted) return
    const node = this.context.createBufferSource()
    node.buffer = clip
    let release: (() => void) | undefined
    const path = this.motions.get(name)
    if (path && vary) node.playbackRate.value = [1, 1.028, 0.98, 1.044, 0.964][this.variation++ % 5]
    if (this.spatial && path && typeof this.context.createPanner === 'function') {
      try {
        this.stage ??= createStage(this.context, this.effects)
        release = this.stage.place(node, path, x, y)
      } catch {
        node.disconnect()
      }
    }
    if (!release) node.connect(this.effects)
    this.startEffect(node, release)
  }

  audition(name: Cue) {
    this.clearEffects()
    if (!this.loaded) this.pending = { name }
    else this.cue(name)
  }

  frame(events: unknown) {
    const ac = this.context
    if (!ac || !this.effects || !this.playing || this.muted || this.paused || !Array.isArray(events)) return
    const now = ac.currentTime
    this.tokens = Math.min(4, this.tokens + (now - this.last) * 16)
    this.last = now
    for (const event of this.arrangement ? remixTones(this.arrangement, events) : events.slice(0, 4)) {
      if (this.tokens < 1 || this.active.size >= 4) break
      const cue = typeof event === 'string' ? event : event?.cue
      if (isCue(cue) && cue !== 'win' && cue !== 'lose') {
        const x = Number.isFinite(event.x) ? clamp(event.x, 0, 960) : undefined
        const y = Number.isFinite(event.y) ? clamp(event.y, 0, 540) : undefined
        this.tokens--
        if (this.worker) this.pending = { name: cue, x, y }
        else this.cue(cue, x, y, true)
      } else if (Array.isArray(event) && Number.isFinite(event[0]) && Number.isFinite(event[1])) {
        this.tokens--
        const osc = ac.createOscillator()
        const envelope = ac.createGain()
        const until = now + clamp(event[1], 0.03, 0.4)
        osc.type = 'triangle'
        osc.frequency.value = clamp(event[0], 100, 1800)
        envelope.gain.setValueAtTime(0.22, now)
        envelope.gain.exponentialRampToValueAtTime(0.0001, until)
        osc.connect(envelope)
        envelope.connect(this.effects)
        this.startEffect(osc, () => envelope.disconnect())
        osc.stop(until)
      }
    }
  }

  finish(won: boolean) {
    this.playing = false
    this.stopLoop()
    const name = won ? 'win' : 'lose'
    if (this.worker) this.pending = this.muted ? undefined : { name }
    else if (this.clips.has(name)) {
      this.clearEffects()
      this.cue(name)
    }
  }
  private stopLoop() {
    this.loop?.stop()
    this.loop?.disconnect()
    this.loop = undefined
  }
  private clearEffects() {
    for (const node of this.active) {
      node.stop()
      node.disconnect()
    }
    this.active.clear()
    this.clearRoom()
    this.pending = undefined
    this.tokens = 4
  }
  stop() {
    this.playing = false
    this.paused = false
    this.stopLoop()
    this.clearEffects()
  }
  changeScore(game?: string) {
    this.stopLoop()
    this.clearEffects()
    this.worker?.terminate()
    this.worker = undefined
    this.track = undefined
    this.loaded = false
    this.clips.clear()
    this.motions.clear()
    this.variation = 0
    this.arrangement = game
  }
  dispose() {
    this.changeScore()
    void this.context?.close().catch(() => {})
  }
}
