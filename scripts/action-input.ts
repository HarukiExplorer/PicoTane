import { readFile } from 'node:fs/promises'
import { requestSchema } from '../server/contract.ts'

export async function readRequest() {
  const event = JSON.parse(await readFile(process.env.GITHUB_EVENT_PATH!, 'utf8'))
  const task = requestSchema.parse(JSON.parse(event.inputs.request))
  if (task.task !== event.inputs.task) throw new Error('Request does not match its task ID')
  return task
}
