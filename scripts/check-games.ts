import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { launchPlayer, playtest } from './playtest.ts'
import { metaSchema } from '../shared/validation.ts'
import { gameIdPattern } from '../shared/model.ts'

const root = process.argv[2] || 'PicoTane-Games/games'
const browser = await launchPlayer()
try {
  for (const id of await readdir(root)) {
    if (!gameIdPattern.test(id)) throw new Error('Invalid directory')
    const game = join(root, id)
    const source = await readFile(join(game, 'game.js'), 'utf8')
    const meta = metaSchema.parse(JSON.parse(await readFile(join(game, 'game.json'), 'utf8')))
    const cover = await playtest(browser, source, meta.audio)
    await mkdir('.tmp/screens', { recursive: true })
    await writeFile(join('.tmp/screens', id + '.webp'), cover)
    console.log(id + ' passed')
  }
} finally {
  await browser.close()
}
