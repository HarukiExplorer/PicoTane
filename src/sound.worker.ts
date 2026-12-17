import type { AudioPlan } from '../shared/audio'
import { renderAudio } from '../shared/synth'

// This worker loads only our synthesizer. The game has a separate, sandboxed worker.
self.onmessage = (e: MessageEvent<AudioPlan>) => {
  const bank = renderAudio(e.data)
  const parts = Object.values(bank.effects)
  if (bank.music) parts.push(bank.music)
  if (bank.right) parts.push(bank.right)
  self.postMessage(bank, { transfer: parts.map((part) => part.buffer) })
}
