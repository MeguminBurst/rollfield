import { readFileSync, statSync } from 'node:fs'
import { parseUsers, compare, type Limits } from './engine.ts'
const usage =
  'node dist/rollfield.mjs USERS.csv BEFORE.json AFTER.json [--max-changed N] [--max-exits N]'
function read(path: string) {
  if (statSync(path).size > 5_000_000) throw Error('单文件不超过 5 MB')
  return readFileSync(path, 'utf8').replace(/^\uFEFF/, '')
}
const [file, a, b, ...args] = process.argv.slice(2)
if (file === '--help') console.log(usage)
else
  try {
    if (!file || !a || !b) throw Error(usage)
    const limits: Limits = {}
    while (args.length) {
      const key = args.shift(),
        val = args.shift()
      if (!val || !/^\d+$/.test(val)) throw Error(usage)
      if (key === '--max-changed' && limits.changed === undefined) limits.changed = Number(val)
      else if (key === '--max-exits' && limits.exited === undefined) limits.exited = Number(val)
      else throw Error(usage)
    }
    const result = compare(parseUsers(read(file)), JSON.parse(read(a)), JSON.parse(read(b)), limits)
    console.log(JSON.stringify(result, null, 2))
    if (!result.passed) process.exitCode = 2
  } catch (error) {
    console.error((error as Error).message)
    process.exitCode = 1
  }
