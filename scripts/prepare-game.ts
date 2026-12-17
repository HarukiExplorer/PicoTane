import { mkdir, writeFile } from 'node:fs/promises'
import { appendFileSync } from 'node:fs'
import { githubApi } from '../server/github.ts'
import { metaSchema, validateCode } from '../shared/validation.ts'
import { develop } from './develop.ts'
import { readRequest } from './action-input.ts'

const task = await readRequest()
const api = githubApi(process.env.GITHUB_TOKEN)
const draft = await develop(
  task,
  async (id, sha) => {
    async function read(name: string) {
      const data = await api<{ encoding: string; content: string }>(
        'contents/games/' + id + '/' + name + '?ref=' + (sha ?? 'main'),
      )
      if (data.encoding !== 'base64' || data.content.length > 70000) throw new Error('Invalid source file')
      return Buffer.from(data.content, 'base64').toString('utf8')
    }
    const [meta, code] = await Promise.all([read('game.json'), read('game.js')])
    return { meta: metaSchema.parse(JSON.parse(meta)), code: validateCode(code) }
  },
  ({ input, cached, output, model }) => {
    const summary =
      (model ? 'OpenAI model — ' + model + '\n\n' : '') +
      'OpenAI tokens — input ' +
      input +
      ' (including ' +
      cached +
      ' cached), output ' +
      output
    console.log(summary)
    if (process.env.GITHUB_STEP_SUMMARY) {
      try {
        appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + '\n')
      } catch {
        console.warn('Unable to write the usage summary. Counts are available in the build log.')
      }
    }
  },
)
await mkdir('candidate', { recursive: true })
await writeFile('candidate/game.json', JSON.stringify(draft.meta, null, 2) + '\n')
await writeFile('candidate/game.js', draft.code)
