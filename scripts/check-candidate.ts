import { readFile, writeFile } from 'node:fs/promises'
import { launchPlayer, playtest } from './playtest.ts'
import { metaSchema } from '../shared/validation.ts'

const meta = metaSchema.parse(JSON.parse(await readFile('candidate/game.json', 'utf8')))

const browser = await launchPlayer()
try {
  const source = await readFile('candidate/game.js', 'utf8')
  const image = await playtest(browser, source, meta.audio)
  await writeFile('candidate/cover.webp', image)
} finally {
  await browser.close()
}
