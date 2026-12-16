import { readFile, writeFile } from 'node:fs/promises'
import { launchPlayer, playtest } from './playtest.ts'

const browser = await launchPlayer()
try {
  const source = await readFile('candidate/game.js', 'utf8')
  const image = await playtest(browser, source)
  await writeFile('candidate/cover.webp', image)
} finally {
  await browser.close()
}
