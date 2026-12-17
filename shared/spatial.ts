import type { Motion } from './audio.ts'

// Both the game player and the local WAV exporter use this Web Audio graph.
// Keep it self-contained so the offline renderer can install the same function.
export function createStage(ac: BaseAudioContext, output: AudioNode) {
  const room = ac.createConvolver()
  room.normalize = false
  const impulse = ac.createBuffer(2, Math.ceil(ac.sampleRate * 0.74), ac.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch)
    let seed = 48217 + ch * 763
    let last = 0
    for (let i = Math.floor(ac.sampleRate * 0.036); i < data.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const t = i / ac.sampleRate
      // Decorrelation, high frequency damping and a short, diffuse decay.
      last = last * 0.55 + (seed / 2147483648 - 1) * 0.45
      data[i] = last * Math.exp(-8.4 * (t - 0.036)) * 0.028 * Math.sqrt(48000 / ac.sampleRate)
    }
    for (const [sec, gain] of [
      [0.012, 0.24],
      [0.023, -0.19],
      [0.034, 0.14],
      [0.051, 0.09],
      [0.077, -0.07],
      [0.113, 0.045],
    ]) {
      const time = sec * (ch ? 1.13 : 0.92)
      data[Math.round(time * ac.sampleRate)] += gain
    }
  }
  room.buffer = impulse
  room.connect(output)
  function place(source: AudioBufferSourceNode, motion: Motion, x?: number, y?: number) {
    const p = ac.createPanner()
    p.panningModel = 'HRTF'
    p.distanceModel = 'inverse'
    p.refDistance = 1
    p.rolloffFactor = 0.55
    const near = Number.isFinite(x) ? Math.max(-1, Math.min(1, (x! - 480) / 480)) : 0
    const high = Number.isFinite(y) ? Math.max(-1, Math.min(1, (270 - y!) / 270)) : 0
    const side = near > 0 ? -1 : 1
    // Listener at the origin, looking toward negative Z. Distances are in metres.
    const paths: Record<Motion, number[][]> = {
      focus: [
        [0, near * 1.6, high * 1.2, -1],
        [1, near * 2, high * 1.4, -1.5],
      ],
      sweep: [
        [0, -1.9 * side, 0.1, -0.45],
        [0.45, 0, 0.25, -1.05],
        [0.84, 1.7 * side, 0.08, -0.25],
        [1, 2 * side, 0, 0.3],
      ],
      rise: [
        [0, near * 1.3 - 0.55 * side, high - 0.8, -1],
        [0.47, near * 0.7 + 0.25 * side, 0.7, -0.94],
        [0.85, 0.8 * side, 1.4, 0.5],
        [1, 0.55 * side, 2.3, 1.35],
      ],
      fall: [
        [0, 1.5 * side, 1.25, -1],
        [0.45, 0.35 * side, -0.15, -1],
        [0.78, -0.7 * side, -1.3, 0.36],
        [1, -1.7 * side, -1.5, 1.7],
      ],
      orbit: [
        [0, -1.33 * side, 0.1, -0.08],
        [0.22, -0.24 * side, 0.46, -1.14],
        [0.47, 1.24 * side, 0.25, 0],
        [0.72, 0.12 * side, 0.67, 1.17],
        [0.95, -1.18 * side, 0.25, 0.1],
        [1, -1.12 * side, 0.15, -0.63],
      ],
      approach: [
        [0, near * 2 + 0.75 * side, 0.3, -2.1],
        [0.12, near, -0.07, -0.84],
        [0.45, near * 1.5 - 0.72 * side, -0.2, -0.85],
        [1, -1.65 * side, -0.6, 0.9],
      ],
      pass: [
        [0, -2.7 * side, 0.35, 1.95],
        [0.24, -1.42 * side, 0.5, 0.35],
        [0.44, -0.33 * side, 1, -0.21],
        [0.62, 0.72 * side, 0.62, -0.86],
        [0.87, 2 * side, 0.1, -0.32],
        [1, 3.8 * side, 0.25, 0.7],
      ],
      recede: [
        [0, near + 0.5 * side, high, -0.9],
        [0.35, -0.61 * side, 0.46, -0.9],
        [0.67, -1.56 * side, 0.9, 0.7],
        [1, -2.7 * side, 1.03, 3.6],
      ],
    }
    // Reinforce the side of the moving source while leaving centered cues centered.
    // Some headphones and laptop speakers have little separation at low frequencies.
    const pan = ac.createStereoPanner()
    const now = ac.currentTime
    const duration = source.buffer!.duration / source.playbackRate.value
    for (const [i, [portion, px, py, pz]] of paths[motion].entries()) {
      const t = now + portion * duration
      const balance = (0.61 * px) / Math.hypot(px, py, pz)
      if (i === 0) pan.pan.setValueAtTime(balance, t)
      else pan.pan.linearRampToValueAtTime(balance, t)
      for (const [param, value] of [
        [p.positionX, px],
        [p.positionY, py],
        [p.positionZ, pz],
      ] as const) {
        if (i === 0) param.setValueAtTime(value, t)
        else param.linearRampToValueAtTime(value, t)
      }
    }
    const send = ac.createGain()
    send.gain.value = motion === 'focus' ? 0.17 : motion === 'orbit' || motion === 'recede' ? 0.42 : 0.29
    source.connect(p)
    p.connect(pan)
    pan.connect(output)
    source.connect(send)
    send.connect(room)
    return () => {
      p.disconnect()
      pan.disconnect()
      send.disconnect()
    }
  }
  return {
    place,
    close() {
      room.disconnect()
    },
  }
}
