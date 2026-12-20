import { launch } from '../scripts/chrome.mjs'
import { readFileSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
mkdirSync('artifacts', { recursive: true })
const browser = await launch()
try {
  const page = await browser.newPage({ viewport: { width: 1340, height: 1070 }, offline: true })
  page.setDefaultTimeout(4500)
  const requests = [],
    errors = []
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) requests.push(r.url())
  })
  page.on('pageerror', (err) => errors.push(err.message))
  await page.goto(new URL('../dist/Rollfield.html', import.meta.url).href)
  const text = (sel) => page.innerText(sel)
  assert.equal(await text('#changed'), '165')
  assert.equal(await text('#verdict'), '超出预算')
  assert.equal(await page.locator('#field button').count(), 480)
  assert.match(await text('#person'), /user-0012/)
  assert.match(await text('#paths'), /1.10.3 < 2.0.0/)
  await page.screenshot({ path: 'docs/preview.jpg', quality: 93 })
  await page.click('#state-entered')
  assert.equal(await page.locator('#field .dim').count(), 342)
  await page.locator('#field button').first().click()
  assert.match(await text('#person'), /user-0001/)
  await page.keyboard.press('ArrowRight')
  assert.match(await text('#person'), /user-0002/)
  await page.click('#expand')
  assert.equal(await text('#changed'), '93')
  assert.equal(await text('#verdict'), '通过')
  await page.click('#rotate')
  assert.equal(await text('#changed'), '117')
  assert.match(await text('#stable'), /480/)
  await page.click('#mixed')
  await page.locator('#b').press('Home')
  assert.equal(await text('#pb'), '0%')
  assert.equal(await text('#changed'), '87')
  await page.click('#demo')
  await page.fill('#maxChanged', '165')
  assert.equal(await text('#verdict'), '通过')
  await page.fill('#maxExits', '-1')
  assert.ok(await page.isDisabled('#download'))
  await page.fill('#maxExits', '26')
  const save = async (id) => {
    const wait = page.waitForEvent('download')
    await page.click(id)
    return JSON.parse(readFileSync(await (await wait).path(), 'utf8'))
  }
  const report = await save('#download')
  assert.equal(report.counts.entered, 138)
  assert.equal(report.passed, false)
  await page.click('#edit')
  assert.equal((await save('#saveA')).percent, 30)
  await page.setInputFiles('#people', {
    name: 'bad.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('invalid'),
  })
  await page.click('#apply')
  await page.waitForSelector('#error:not(:empty)')
  assert.equal(await text('#changed'), '165')
  const sample = JSON.parse(readFileSync('examples/users.json', 'utf8'))
  sample.push({ ...sample[0], id: '<i>user</i>' })
  await page.setInputFiles('#people', {
    name: 'sample.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(sample)),
  })
  await page.click('#apply')
  await page.waitForSelector('#editor', { state: 'hidden' })
  assert.equal(await text('#verdict'), '未设置')
  await page.click('#next')
  assert.equal(await page.locator('#field button').count(), 1)
  assert.match(await text('#person'), /<i>user/)
  assert.equal(await page.locator('#person strong i').count(), 0)
  await page.fill('#query', 'user-0037')
  await page.keyboard.press('Enter')
  assert.match(await text('#person'), /user-0037/)
  await page.click('#edit')
  await page.setInputFiles('#people', 'examples/users.csv')
  await page.fill('#right', '{}')
  await page.click('#apply')
  await page.waitForSelector('#error:not(:empty)')
  const pending = page.waitForEvent('filechooser')
  await page.click('#readB')
  await (await pending).setFiles('examples/after.json')
  await page.waitForFunction(() => document.getElementById('right').value.includes('notebook-preview'))
  await page.click('#apply')
  await page.waitForSelector('#editor', { state: 'hidden' })
  assert.equal(await text('#changed'), '165')
  await page.click('#demo')
  for (const width of [1340, 1120, 980, 880, 740, 575, 390, 335]) {
    await page.setViewportSize({ width, height: 940 })
    await page.screenshot({ path: 'artifacts/width-' + width + '.png', fullPage: true })
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
      'overflow ' + width,
    )
  }
  assert.deepEqual(requests, [])
  assert.deepEqual(errors, [])
  console.log('Offline browser passed: 8 widths, presets, keyboard, budgets, imports, paging and export')
} finally {
  await browser.close()
}
