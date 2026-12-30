// A folder for one test file, gone when that file's process ends, also after a failure.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const made = []
process.on('exit', () => made.forEach(dir => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })))
export function temp(name) {
  made.push(mkdtempSync(join(tmpdir(), name)))

  return made.at(-1)
}
