import { writeFileSync, readFileSync } from 'node:fs'
function save(file, content) {
  const p = 'examples/' + file
  if (process.argv.includes('--check')) {
    if (content !== readFileSync(p, 'utf8').replaceAll('\r\n', '\n')) throw Error('Drift in ' + file)
  } else writeFileSync(p, content)
}
let state = 418
function pick(group) {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0
  return group[(state >>> 12) % group.length]
}
const data = Array.from({ length: 480 }, (_, i) => ({
  id: 'user-' + String(i + 1).padStart(4, '0'),
  version: pick(['1.6.2', '1.7.0', '1.10.3', '2.0.0', '2.1.4', '2.4.0', '2.10.1', '3.0.2']),
  platform: pick(['ios', 'android', 'web']),
  segment: pick(['reader', 'writer', 'studio']),
}))
const a = {
  seed: 'notebook-preview',
  minVersion: '1.7.0',
  platforms: [],
  segments: ['reader', 'writer'],
  percent: 30,
}
const b = { ...a, minVersion: '2.0.0', segments: [], percent: 65 }
for (const [key, obj] of Object.entries({ before: a, after: b, users: data }))
  save(key + '.json', JSON.stringify(obj, null, 2) + '\n')
save(
  'users.csv',
  'id,version,platform,segment\n' + data.map((u) => Object.values(u).join(',')).join('\n') + '\n',
)
