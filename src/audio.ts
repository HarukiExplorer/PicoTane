import { isAudioPlan, isCue, type AudioPlan, type Cue } from '../shared/audio'
import { sampleRate, type SoundBank } from '../shared/synth'

export interface Levels {
  music: number
  effects: number
  muted: boolean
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
  private pending?: Cue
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
      this.music.connect(this.context.destination)
      this.effects.connect(this.context.destination)
    }
    this.levels(levels)
    const ac = this.context
    if (!ac) return
    if (!this.paused) void ac.resume().catch(() => {})
    if (!this.loaded && !this.worker && isAudioPlan(plan)) {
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
        const buffer = (pcm: Float32Array) => {
          const clip = ac.createBuffer(1, pcm.length, sampleRate)
          clip.getChannelData(0).set(pcm)
          return clip
        }
        if (data.music) this.track = buffer(data.music)
        for (const [key, value] of Object.entries(data.effects))
          if (isCue(key)) this.clips.set(key, buffer(value))
        this.loaded = true
        this.startLoop()
        if (this.pending) this.cue(this.pending)
        this.pending = undefined
      }
      worker.postMessage(plan)
    }
    this.startLoop()
  }

  levels(levels: Levels) {
    this.muted = levels.muted
    const ac = this.context
    if (!ac || !this.music || !this.effects) return
    const level = (v: number) => (this.muted || !Number.isFinite(v) ? 0 : clamp(v, 0, 100) / 100)
    // Maximum peak = 0.36 music + 4 x 0.39 x 0.38 effects, below full scale.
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

  private startEffect(source: SoundSource, gain?: GainNode) {
    this.active.add(source)
    source.onended = () => {
      this.active.delete(source)
      source.disconnect()
      gain?.disconnect()
    }
    source.start()
  }

  private cue(name: Cue) {
    const clip = this.clips.get(name)
    if (!clip || !this.context || !this.effects || this.muted) return
    const node = this.context.createBufferSource()
    node.buffer = clip
    node.connect(this.effects)
    this.startEffect(node)
  }

  audition(name: Cue) {
    this.clearEffects()
    if (!this.loaded) this.pending = name
    else this.cue(name)
  }

  frame(events: unknown) {
    const ac = this.context
    if (!ac || !this.effects || !this.playing || this.muted || this.paused || !Array.isArray(events)) return
    const now = ac.currentTime
    this.tokens = Math.min(4, this.tokens + (now - this.last) * 16)
    this.last = now
    for (const event of events.slice(0, 4)) {
      if (this.tokens < 1 || this.active.size >= 4) break
      if (isCue(event) && event !== 'win' && event !== 'lose') {
        this.tokens--
        if (this.worker) this.pending = event
        else this.cue(event)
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
        this.startEffect(osc, envelope)
        osc.stop(until)
      }
    }
  }

  finish(won: boolean) {
    this.playing = false
    this.stopLoop()
    const name = won ? 'win' : 'lose'
    if (this.worker) this.pending = this.muted ? undefined : name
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
    this.pending = undefined
    this.tokens = 4
  }
  stop() {
    this.playing = false
    this.paused = false
    this.stopLoop()
    this.clearEffects()
  }
  dispose() {
    this.stop()
    this.worker?.terminate()
    this.worker = undefined
    void this.context?.close().catch(() => {})
  }
}
