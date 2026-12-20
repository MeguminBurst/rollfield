import {
  compare,
  parseUsers,
  policy,
  states,
  type State,
  type User,
  type Report,
  type Policy,
  type Limits,
} from './engine.ts'
declare const A: Policy, B: Policy, SAMPLE: string
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const input = (id: string) => $<HTMLInputElement>(id)
const btn = (id: string) => $<HTMLButtonElement>(id)
const area = (id: string) => $<HTMLTextAreaElement>(id)
const editor = $<HTMLDialogElement>('editor')
const names = { entered: '新增开启', exited: '退出', kept: '持续开启', held: '持续关闭' }
const presets = ['mixed', 'expand', 'rotate']
const n = (v: number) => v.toLocaleString('en-US')
const pretty = (v: unknown) => JSON.stringify(v, null, 2)
const limit = 480
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', value = '') {
  const e = document.createElement(tag)
  e.className = cls
  e.textContent = value
  return e
}
function press(e: HTMLElement, active: boolean) {
  e.setAttribute('aria-pressed', String(active))
}
for (let i = 0; i < 10; i++) {
  const petal = document.createElementNS('http://www.w3.org/2000/svg', 'ellipse')
  for (const [k, v] of Object.entries({
    cx: '24',
    cy: '11',
    rx: '4.2',
    ry: '10.5',
    fill: i < 4 ? '#f07b4d' : '#6b4bce',
    transform: 'rotate(' + i * 36 + ' 24 24)',
  }))
    petal.setAttribute(k, v)
  $('logo').append(petal)
}
let people: User[],
  left: Policy,
  right: Policy,
  report: Report,
  chosen = 0,
  preset = '',
  example = true,
  filter: State | undefined
type Row = Report['rows'][number]
const pg = () => Math.floor(chosen / limit)
function caps() {
  const limits: Limits = {}
  for (const [id, key] of [
    ['maxChanged', 'changed'],
    ['maxExits', 'exited'],
  ] as const) {
    const value = input(id).value.trim()
    if (!value) continue
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) return undefined
    limits[key] = Number(value)
  }
  return limits
}
function budget() {
  const valid = caps() !== undefined
  $('verdict').textContent = !valid
    ? '请填非负整数'
    : !report.checks.length
      ? '未设置'
      : report.passed
        ? '通过'
        : '超出预算'
  $('verdict').className = valid && report.passed ? '' : 'over'
  btn('download').disabled = !valid
  for (const [id, key] of [
    ['changedNote', 'changed'],
    ['exitNote', 'exited'],
  ] as const) {
    const check = report.checks.find((c) => c.key === key)
    $(id).textContent = '实际 ' + n(report.counts[key])
    $(id).className = check && !check.pass ? 'over' : ''
  }
}
function details(id: string, p: Policy, count: number) {
  $(id).replaceChildren()
  for (const [key, value] of [
    ['最低版本', p.minVersion],
    ['平台', p.platforms.join(', ') || '不限'],
    ['人群', p.segments.join(', ') || '不限'],
    ['种子', p.seed],
    ['符合条件', n(count) + ' 人'],
  ]) {
    $(id).append(el('dt', '', key), el('dd', '', value))
  }
}
function inform(i: number) {
  const r = report.rows[i]
  $('tooltip').textContent =
    r.user.id +
    '　·　' +
    names[r.state] +
    '　·　桶号 ' +
    r.before.slot +
    (r.before.slot === r.after.slot ? '' : ' → ' + r.after.slot)
}
function trace() {
  const row = report.rows[chosen],
    u = row.user
  const state = el('span', 'who ' + row.state)
  state.append(el('i'), names[row.state])
  $('person').replaceChildren(
    el('strong', '', u.id),
    state,
    el('span', '', u.version + '　/　' + u.platform + '　/　' + u.segment),
  )
  $('paths').replaceChildren()
  for (const [p, r, k] of [
    [left, row.before, 'A'],
    [right, row.after, 'B'],
  ] as const) {
    const axis = el('div', 'axis')
    axis.append(el('b', k === 'A' ? 'tag' : 'tag b', k))
    const threshold = p.percent * 100
    const vals = [
      u.version + (r.stop === 0 ? ' < ' : ' ≥ ') + p.minVersion,
      u.platform,
      u.segment,
      r.slot + (r.slot < threshold ? ' < ' : ' ≥ ') + threshold,
    ]
    const labels = ['版本', '平台', '人群', '分桶']
    vals.forEach((v, i) => {
      const skipped = r.stop !== -1 && i > r.stop
      const step = el('div', skipped ? 'wait' : r.stop === i ? 'no' : 'yes')
      step.append(
        el('strong', '', labels[i] + (skipped ? ' · 跳过' : r.stop === i ? ' · 未通过' : ' · 通过')),
        skipped && i === 3 ? '桶号 ' + r.slot : v,
      )
      axis.append(step)
    })
    axis.append(el('em', r.enabled ? 'on' : 'off', r.enabled ? '开启' : '关闭'))
    $('paths').append(axis)
  }
  inform(chosen)
}
function highlight() {
  for (const [j, node] of Array.from($('field').children).entries()) {
    const i = pg() * limit + j
    press(node as HTMLElement, i === chosen)
    ;(node as HTMLElement).tabIndex = i === chosen ? 0 : -1
  }
  trace()
}
function select(i: number, focus = false) {
  const page = pg()
  chosen = Math.min(Math.max(i, 0), report.rows.length - 1)
  if (filter && filter !== report.rows[chosen].state) {
    filter = undefined
    dots()
  } else if (page !== pg()) dots()
  else highlight()
  if (focus) ($('field').children[chosen % limit] as HTMLButtonElement).focus()
}
function dots() {
  const start = pg() * limit
  const grid = $('field')
  grid.replaceChildren()
  for (const key of states) press($('state-' + key), filter === key)
  for (const [j, row] of report.rows.slice(start, start + limit).entries()) {
    const index = j + start
    const point = el('button', row.state + (filter && row.state !== filter ? ' dim' : ''))
    point.title = row.user.id + ' · ' + names[row.state]
    point.setAttribute('aria-label', point.title)
    point.onclick = () => select(index, true)
    point.onmouseenter = () => inform(index)
    point.onmouseleave = () => inform(chosen)
    point.onkeydown = (e) => {
      const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').length
      const offset = (
        { ArrowUp: -cols, ArrowDown: cols, ArrowLeft: -1, ArrowRight: 1 } as Record<string, number>
      )[e.key]
      if (offset) {
        e.preventDefault()
        select(index + offset, true)
      }
    }
    grid.append(point)
  }
  $('pager').textContent =
    start + 1 + '–' + Math.min(start + limit, people.length) + ' / ' + n(people.length)
  btn('prev').disabled = start === 0
  btn('next').disabled = start + limit >= people.length
  highlight()
}
function render() {
  report = compare(people, left, right, caps())
  const c = report.counts
  $('source').textContent =
    (example ? '示例　/　笔记时间线' : '本地匿名数据') + '　·　' + n(c.total) + ' 人'
  $('stable').textContent = c.moved ? '桶号变化 ' + n(c.moved) + ' 人' : '全部桶号保持稳定'
  for (const id of presets) press($(id), preset === id)
  btn('mixed').disabled = !example
  $('pa').textContent = left.percent + '%'
  $('pb').textContent = right.percent + '%'
  input('a').value = String(left.percent)
  input('b').value = String(right.percent)
  details('infoA', left, c.eligibleA)
  details('infoB', right, c.eligibleB)
  $('enabled').replaceChildren(n(c.before), el('i', '', '→'), n(c.after))
  $('net').textContent = (c.net > 0 ? '+' : '') + n(c.net)
  $('net').style.color = c.net < 0 ? '#b74c26' : ''
  $('changed').textContent = n(c.changed)
  $('legend').replaceChildren()
  for (const state of states) {
    const chip = el('button', state)
    chip.id = 'state-' + state
    chip.append(el('b'), names[state], el('strong', '', n(c[state])))
    chip.disabled = !c[state]
    chip.onclick = () => {
      filter = filter === state ? undefined : state
      if (filter) chosen = report.rows.findIndex((r) => r.state === filter)
      dots()
    }
    $('legend').append(chip)
  }
  filter = undefined
  if (chosen < 0) {
    const first = report.rows.findIndex((r) => r.state === 'exited')
    chosen = first < 0 ? 0 : first
  }
  budget()
  dots()
}
function demo() {
  people = parseUsers(SAMPLE)
  example = true
  left = { ...A }
  right = { ...B }
  preset = 'mixed'
  input('maxChanged').value = '150'
  input('maxExits').value = '30'
  input('query').value = ''
  input('query').setCustomValidity('')
  chosen = -1
  render()
}
$('demo').onclick = demo
$('mixed').onclick = () => {
  left = { ...A }
  right = { ...B }
  preset = 'mixed'
  render()
}
$('expand').onclick = () => {
  right = { ...left, percent: Math.min(100, left.percent + 35) }
  preset = 'expand'
  render()
}
$('rotate').onclick = () => {
  const seed =
    left.seed.length <= 77 ? left.seed + '-r2' : left.seed.endsWith('2') ? 'rotated-3' : 'rotated-2'
  right = { ...left, seed }
  preset = 'rotate'
  render()
}
for (const id of ['a', 'b'])
  input(id).oninput = () => {
    const p = id === 'a' ? left : right
    p.percent = input(id).valueAsNumber
    preset = ''
    render()
  }
for (const id of ['maxChanged', 'maxExits'])
  input(id).oninput = () => {
    report = compare(people, left, right, caps())
    budget()
  }
$('prev').onclick = () => select((pg() - 1) * limit)
$('next').onclick = () => select((pg() + 1) * limit)
input('query').oninput = () => input('query').setCustomValidity('')
$('find').onsubmit = (e) => {
  e.preventDefault()
  const query = input('query'),
    i = people.findIndex((u) => u.id === query.value.trim())
  if (i < 0) {
    query.setCustomValidity('没有找到该用户 ID')
    query.reportValidity()
    return
  }
  select(i)
}
function download(file: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([pretty(data)], { type: 'application/json' }))
  const a = el('a')
  a.href = url
  a.download = file
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
$('download').onclick = () => download('rollfield-report.json', report)
function open() {
  area('left').value = pretty(left)
  area('right').value = pretty(right)
  input('people').value = ''
  $('error').textContent = ''
  editor.showModal()
}
$('edit').onclick = $('rules').onclick = open
$('close').onclick = () => editor.close()
for (const suffix of ['A', 'B']) {
  const fileInput = input('file' + suffix)
  $('read' + suffix).onclick = () => {
    fileInput.value = ''
    fileInput.click()
  }
  fileInput.onchange = async () => {
    const file = fileInput.files?.[0]
    if (!file) return
    btn('apply').disabled = true
    try {
      if (file.size > 5_000_000) throw Error('策略文件不能超过 5 MB')
      const rule = policy(JSON.parse(await file.text()))
      if (editor.open) area(suffix === 'A' ? 'left' : 'right').value = pretty(rule)
      $('error').textContent = ''
    } catch (error) {
      $('error').textContent = (error as Error).message
    } finally {
      btn('apply').disabled = false
    }
  }
}
$('saveUsers').onclick = () => download('users.json', people)
function readPolicy(id: string) {
  try {
    return policy(JSON.parse(area(id).value))
  } catch (e) {
    throw Error((id === 'left' ? '原策略' : '候选策略') + ' · ' + (e as Error).message)
  }
}
for (const [id, k] of [
  ['saveA', 'left'],
  ['saveB', 'right'],
])
  $(id).onclick = () => {
    try {
      download(k === 'left' ? 'before.json' : 'after.json', readPolicy(k))
      $('error').textContent = ''
    } catch (e) {
      $('error').textContent = (e as Error).message
    }
  }
$('apply').onclick = async () => {
  btn('apply').disabled = true
  try {
    const a = readPolicy('left'),
      b = readPolicy('right')
    const file = input('people').files?.[0]
    if (file && file.size > 5_000_000) throw Error('文件不能超过 5 MB')
    const sample = file ? parseUsers(await file.text()) : people
    if (!editor.open) return
    if (file) {
      example = false
      input('maxChanged').value = ''
      input('maxExits').value = ''
      input('query').value = ''
      input('query').setCustomValidity('')
    }
    people = sample
    left = a
    right = b
    preset = ''
    chosen = -1
    render()
    editor.close()
  } catch (e) {
    $('error').textContent = (e as Error).message
  } finally {
    btn('apply').disabled = false
  }
}
demo()
