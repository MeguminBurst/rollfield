import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import {
  compare,
  users,
  policy,
  decide,
  parseUsers,
  bucket,
  atLeast,
  type Policy,
  type User,
} from '../src/engine.ts'
const file = (p: string) => readFileSync('examples/' + p, 'utf8')
const sample = parseUsers(file('users.csv')),
  a = policy(JSON.parse(file('before.json'))),
  b = policy(JSON.parse(file('after.json')))
test('480 anonymous users, independent transition categories', () => {
  const r = compare(sample, a, b)
  assert.deepEqual(r.counts, {
    total: 480,
    entered: 138,
    exited: 27,
    kept: 60,
    held: 255,
    before: 87,
    after: 198,
    changed: 165,
    eligibleA: 273,
    eligibleB: 308,
    net: 111,
    moved: 0,
  })
  assert.equal(r.rows[11].user.id, 'user-0012')
  assert.equal(r.rows[11].state, 'exited')
  assert.equal(r.rows[11].after.stop, 0)
  assert.equal(r.rows[11].before.slot, 1144)
})
test('numeric version ordering and equality', () => {
  assert.equal(atLeast('1.10.0', '1.9.9'), true)
  assert.equal(atLeast('1.10.0', '2.0.0'), false)
  assert.equal(atLeast('2.0.0', '2.0.0'), true)
  assert.equal(atLeast('1.2.3', '1.2.4'), false)
})
test('ambiguous versions rejected', () => {
  for (const v of ['1', '1.2', '01.2.3', '2.0.0-rc', '-1.2.3', '1000000.1.1', '1.2.3+build'])
    assert.throws(() => atLeast(v, '2.3.4'))
})
test('CSV and JSON agree, including BOM', () => {
  assert.deepEqual(parseUsers('\ufeff' + file('users.json')), sample)
  assert.deepEqual(parseUsers('\ufeff' + file('users.csv').replaceAll('\n', '\r\n')), sample)
})
test('CSV quoted commas, escaped double quotes and reordered fields', () => {
  assert.deepEqual(parseUsers('segment,id,platform,version\n"c,d","ab""cd",ios,2.1.0'), [
    { id: 'ab"cd', version: '2.1.0', platform: 'ios', segment: 'c,d' },
  ])
})
test('malformed CSV and duplicate keys are rejected', () => {
  const h = 'id,platform,version,segment\n'
  for (const tail of [
    '"broken,ios,1.2.3,t',
    '"abc"d,ios,1.2.3,t',
    'user,ios,1.2.3',
    'u,ios,1.2.3,t\n u ,web,2.0.1,a',
  ])
    assert.throws(() => parseUsers(h + tail))
  assert.throws(() => parseUsers('id,id,version,platform\nu,w,1.2.3,ios'))
  assert.throws(() => parseUsers('[]'))
})
test('limits and malformed user objects', () => {
  assert.throws(() => users(Array(10001).fill(sample[0])))
  assert.throws(() => users([{ ...sample[1], id: '' }]))
  assert.throws(() => users([{ ...sample[2], other: 'extra' }]))
  assert.throws(() => users([{ ...sample[3], segment: 1 }]))
})
test('invalid rules and invalid budget are rejected', () => {
  for (const percent of [-1, 0.5, 101, '50', Infinity]) assert.throws(() => policy({ ...a, percent }))
  for (const o of [{ seed: '' }, { segments: 42 }, { platforms: [false] }, { extra: 5 }])
    assert.throws(() => policy({ ...a, ...o }))
  assert.throws(() => compare(sample, a, b, { changed: -1 }))
})
test('bucket reproducibility for Unicode and pair framing', () => {
  assert.equal(bucket('seed', '用户-001'), 5668)
  assert.notEqual(bucket('a', 'bc'), bucket('ab', 'c'))
})
test('first failed stage decides outcome', () => {
  const u = { id: 'x', platform: 'web', version: '2.0.0', segment: 'reader' }
  const p = { ...a, percent: 0, segments: ['writer'], platforms: ['ios'], minVersion: '2.1.0' }
  assert.equal(decide(u, p).stop, 0)
  p.minVersion = '2.0.0'
  assert.equal(decide(u, p).stop, 1)
  p.platforms = []
  assert.equal(decide(u, p).stop, 2)
  p.segments = []
  assert.equal(decide(u, p).stop, 3)
  p.percent = 100
  assert.equal(decide(u, p).stop, -1)
})
test('threshold is strict and endpoints are exact', () => {
  let i = 0
  while (bucket('test', String(i)) % 100 !== 0) i++
  const u = { ...sample[0], id: String(i) }
  const p = {
    ...a,
    segments: [],
    seed: 'test',
    minVersion: '0.0.0',
    percent: bucket('test', u.id) / 100,
  }
  assert.equal(decide(u, p).enabled, false)
  assert.equal(decide(u, { ...p, percent: p.percent + 1 }).enabled, true)
  const c = compare(sample, { ...p, percent: 0 }, { ...p, percent: 100 }).counts
  assert.equal(c.entered, sample.length)
})
test('stable expansion never removes an enabled member', () => {
  const expanded = compare(sample, a, { ...a, percent: 65 }).counts
  assert.equal(expanded.exited, 0)
  assert.equal(expanded.entered, 93)
  assert.equal(expanded.kept, 87)
})
test('seed change can reassign an unchanged eligible population', () => {
  const c = compare(sample, a, { ...a, seed: a.seed + '-r2' }).counts
  assert.equal(c.moved, 480)
  assert.equal(c.changed, 117)
  assert.equal(c.net, -9)
})
test('population order is irrelevant, policies not mutated', () => {
  const first = compare(sample, a, b),
    second = compare([...sample].reverse(), a, b)
  assert.deepEqual(first.rows, second.rows.reverse())
  assert.deepEqual(a, JSON.parse(file('before.json')))
})
test('inclusive limits check actual churn, not net growth', () => {
  assert.equal(compare(sample, a, b, { changed: 165, exited: 27 }).passed, true)
  assert.equal(compare(sample, a, b, { changed: 111 }).passed, false)
  assert.equal(compare(sample, a, b, { exited: 26 }).passed, false)
  assert.equal(compare(sample, a, a, { changed: 0 }).passed, true)
})
// Independent integer arithmetic and set differences for cross-checking.
function enabled(pop: User[], p: Policy) {
  const key = (s: string) => s.split('.').reduce((v, n) => v * 1000000n + BigInt(n), 0n)
  const result = new Set<string>()
  for (const u of pop) {
    if (key(u.version) < key(p.minVersion)) continue
    if (p.platforms.length && !p.platforms.includes(u.platform)) continue
    if (p.segments.length && !p.segments.includes(u.segment)) continue
    let h = 2166136261n
    for (const byte of Buffer.from(JSON.stringify([p.seed, u.id])))
      h = ((h ^ BigInt(byte)) * 16777619n) % 4294967296n
    if (h % 10000n < BigInt(p.percent * 100)) result.add(u.id)
  }
  return result
}
test('180 seeded policy pairs vs independent population sets', () => {
  let state = 33
  const roll = (n: number) => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return (state >>> 9) % n
  }
  const draw = (): Policy => ({
    seed: 'seed-' + roll(5),
    percent: roll(101),
    segments: roll(2) ? ['reader'] : [],
    platforms: roll(2) ? ['web', 'android'] : [],
    minVersion: sample[roll(480)].version,
  })
  for (let i = 0; i < 180; i++) {
    const pop = sample.slice(0, 1 + roll(80)),
      left = draw(),
      right = draw()
    const old = enabled(pop, left),
      next = enabled(pop, right)
    const c = compare(pop, left, right).counts
    assert.equal(c.before, old.size)
    assert.equal(c.after, next.size)
    assert.equal(c.exited, [...old].filter((id) => !next.has(id)).length)
    assert.equal(c.entered, [...next].filter((id) => !old.has(id)).length)
    assert.equal(c.kept + c.exited + c.entered + c.held, pop.length)
  }
})
const cli = (source: string, ...args: string[]) =>
  spawnSync(
    process.execPath,
    ['dist/rollfield.mjs', 'examples/' + source, 'examples/before.json', 'examples/after.json', ...args],
    { encoding: 'utf8' },
  )
test('CLI accepts CSV and JSON and reports equivalent rows', () => {
  const c = cli('users.csv', '--max-changed', '165', '--max-exits', '27')
  assert.equal(c.status, 0)
  assert.deepEqual(JSON.parse(c.stdout), compare(sample, a, b, { changed: 165, exited: 27 }))
  assert.equal(JSON.parse(cli('users.json').stdout).counts.changed, 165)
})
test('failing budget returns 2 with diagnostics, malformed option returns 1', () => {
  const c = cli('users.csv', '--max-exits', '26')
  assert.equal(c.status, 2)
  assert.equal(JSON.parse(c.stdout).passed, false)
  assert.equal(cli('users.csv', '--max-changed', '-1').status, 1)
  assert.equal(cli('users.csv', '--bad', '0').status, 1)
})
