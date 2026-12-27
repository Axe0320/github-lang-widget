import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { buildLanguageStats } from '../lib/chartTree.js'
import { sliceAngles } from '../lib/radialChart.js'

const script = await readFile(new URL('../scriptable/widget-body.js', import.meta.url), 'utf8')

class Stack {
  items = []
  addStack() { const child = new Stack(); this.items.push(child); return child }
  addText(value) { const label = { value }; this.items.push(label); return label }
  addSpacer() {}
  centerAlignContent() {}
  layoutVertically() {}
  get labels() { return this.items.flatMap(item => item.labels ?? [item.value]) }
}

async function run({
  stats = [], statusCode = 200,
  family, parameter, choices = [], privateMode = false, pad = true, version = '17.1', failXL = false,
  scale = 3, screen = { width: 393, height: 852 },
}) {
  let widget
  const menus = []
  const requests = []
  const presentations = []
  const writes = []
  const args = Object.freeze({ widgetParameter: parameter })
  let completed = 0
  await runInNewContext(script.replace('INCLUDE_PRIVATE = false', 'INCLUDE_PRIVATE = ' + privateMode), {
    args,
    config: { runsInWidget: Boolean(family), widgetFamily: family },
    Device: {
      screenScale: () => scale, screenSize: () => screen, isPhone: () => !pad,
      isPad: () => pad, systemVersion: () => version,
    },
    Font: { systemFont: size => size },
    Size: class { constructor(width, height) { Object.assign(this, { width, height }) } },
    Rect: class { constructor(x, y, w, h) { Object.assign(this, { x, y, w, h }) } },
    Point: class { constructor(x, y) { Object.assign(this, { x, y }) } },
    Path: class {
      lines = []
      move() {}
      addLine(point) { this.lines.push(point) }
    },
    DrawContext: class {
      rects = []
      fills = []
      cuts = []
      setFillColor(color) { this.color = color.hex }
      fillRect(rect) { this.rects.push({ ...rect, color: this.color }) }
      fillEllipse() {}
      addPath(path) { this.path = path }
      fillPath() { this.fills.push(this.color) }
      setStrokeColor() {}
      setLineWidth() {}
      strokePath() { this.cuts.push(...this.path.lines) }
      getImage() { return this }
    },
    Color: class { constructor(hex) { this.hex = hex } },
    Keychain: { contains: () => true, get: () => 'fixture', set: (...args) => writes.push(args) },
    Request: class {
      constructor(url) { this.url = new URL(url); requests.push(this) }
      response = { statusCode }
      async loadJSON() { return { stats } }
      async loadImage() { return 'fixture-image' }
    },
    Alert: class {
      labels = []
      addAction(label) { this.labels.push(label) }
      addCancelAction(label) { this.labels.push(label) }
      addSecureTextField() {}
      textFieldValue() { return ' saved ' }
      async presentAlert() {
        menus.push(this.labels)
        return choices.shift() ?? -1
      }
    },
    ListWidget: class extends Stack {
      setPadding(...values) { this.padding = values }
      addImage(image) {
        this.view = {
          image,
          applyFittingContentMode() { this.fit = true },
          centerAlignImage() { this.centered = true },
        }
        return this.view
      }
      presentSmall() { widget = this; presentations.push('small') }
      presentMedium() { widget = this; presentations.push('medium') }
      presentLarge() { widget = this; presentations.push('large') }
      presentExtraLarge() {
        if (failXL) throw new Error('Unavailable')
        widget = this
        presentations.push('extraLarge')
      }
    },
    QuickLook: { present: image => presentations.push(image) },
    Script: {
      setWidget(value) {
        widget = value
        presentations.push(value.backgroundImage ?? value.view?.image)
      },
      complete: () => completed++,
    },
  })
  assert.equal(completed, 1)
  return { menus, requests, presentations, writes, widget }
}

test('home screen parameters keep bar defaults, aliases, scaling and family rules', async () => {
  for (const [parameter, chart, theme] of [
    [undefined, 'bar', 'dark'], ['black', 'bar', 'dark'], ['unknown', 'bar', 'dark'],
    ['白', 'bar', 'light'], ['bar ホワイト', 'bar', 'light'], ['pie', 'pie', 'dark'],
    ['donut', 'donut', 'dark'], ['  PiE   WhiTe  ', 'pie', 'light'], ['DONUT ライト', 'donut', 'light'],
    ['pie 黒', 'pie', 'dark'], ['donut ブラック', 'donut', 'dark'], ['pie ダーク', 'pie', 'dark'],
  ]) {
    const { menus, requests, presentations } = await run({ family: 'large', parameter })
    assert.deepEqual(menus, [])
    assert.deepEqual(presentations, ['fixture-image'])
    const params = requests[0].url.searchParams
    assert.equal(params.get('chart') ?? 'bar', chart)
    assert.equal(params.get('theme'), theme)
    assert.equal(params.get('rowBars'), chart === 'bar' ? '1' : '0')
  }
  for (const [family, w, h, bars] of [
    ['small', 900, 900, '0'], ['medium', 1920, 900, '0'], ['large', 1920, 1920, '1'], ['extraLarge', 3072, 1920, '1'],
  ]) {
    const { requests } = await run({ family, parameter: '  DoNuT   LiGhT BARS  ' })
    const params = requests[0].url.searchParams
    assert.equal(params.get('family'), family)
    assert.equal(params.get('rowBars'), bars)
    assert.equal(+params.get('w'), w)
    assert.equal(+params.get('h'), h)
  }
})

test('preview and normal runs request identical PNGs without modifying stored settings', async () => {
  for (const [size, family] of ['small', 'medium', 'large', 'extraLarge'].entries()) {
    for (const [mode, chart] of ['bar', 'pie', 'donut'].entries()) {
      const askBars = size === 2 && mode !== 0
      for (const bars of askBars ? [true, false] : [false]) {
        const privateMode = chart === 'donut'
        const preview = await run({ choices: [0, size, mode, 1, bars ? 0 : 1], parameter: 'bar dark', privateMode })
        assert.deepEqual(preview.menus[0], privateMode ? ['Preview', 'Set access key', 'Cancel'] : ['Preview', 'Cancel'])
        assert.equal(preview.menus.length, askBars ? 5 : 4)
        if (askBars) assert.deepEqual(preview.menus.at(-1), ['Show bars', 'Hide bars', 'Cancel'])
        assert.deepEqual(preview.presentations, [family])
        assert.deepEqual(preview.writes, [])
        const home = await run({ family, parameter: chart + ' light' + (bars ? ' bars' : ''), privateMode })
        assert.equal(preview.requests[0].url.href, home.requests[0].url.href)
        assert.equal(preview.requests[0].headers?.Authorization, privateMode ? 'Bearer fixture' : undefined)
      }
    }
  }
})

test('cancel at any prompt, key registration and unsupported extra large preview', async () => {
  for (let step = 0; step < 5; step++) {
    const result = await run({ choices: [...[0, 2, 1, 1].slice(0, step), -1], privateMode: true })
    assert.equal(result.menus.length, step + 1)
    assert.deepEqual(result.requests, [])
    assert.deepEqual(result.presentations, [])
    assert.deepEqual(result.writes, [])
  }
  const setup = await run({ choices: [1, 0], privateMode: true })
  assert.deepEqual(setup.writes, [['github-lang-widget:https://github-lang-widget.vercel.app', 'saved']])
  for (const device of [{ pad: false }, { version: '14' }, { failXL: true }]) {
    const result = await run({ choices: [0, 3, 2, 0], ...device })
    assert.deepEqual(result.presentations, ['fixture-image'])
    assert.equal(result.requests[0].url.searchParams.get('family'), 'extraLarge')
  }
})

test('iPhone tall home and Quick Look preview share supported portrait requests', async () => {
  for (const [mode, chart] of ['bar', 'pie', 'donut'].entries()) {
    for (const bars of mode === 0 ? [true] : [true, false]) {
      const parameter = chart + ' dark' + (bars ? ' bars' : '')
      const preview = await run({
        privateMode: true, pad: false, choices: [0, 4, mode, 0, bars ? 0 : 1],
      })
      assert.deepEqual(preview.presentations, ['fixture-image'])
      assert.equal(preview.menus.length, mode === 0 ? 4 : 5)
      const url = preview.requests[0].url
      assert.equal(url.pathname, '/api/private-widget')
      assert.equal(url.searchParams.get('w'), '1026')
      assert.equal(url.searchParams.get('h'), '1662')
      assert.equal(url.searchParams.get('rowBars'), bars ? '1' : '0')
      assert.equal(url.searchParams.get('legendCount'), chart === 'bar' ? '20' : null)
      if (mode) assert.equal(url.searchParams.get('family'), 'large')
      for (const family of ['unrecognized', 'extraLarge', 'large']) {
        const home = await run({
          family, pad: false, privateMode: true,
          parameter: family === 'large' ? parameter + ' TALL' : parameter,
        })
        assert.equal(home.requests[0].url.href, url.href)
        assert.equal(home.requests[0].headers.Authorization, 'Bearer fixture')
        assert.deepEqual(home.presentations, ['fixture-image'])
        assert.equal(home.widget.backgroundImage, undefined)
        assert.equal(home.widget.backgroundColor.hex, '#0d1117')
        assert.deepEqual(home.widget.padding, [0, 0, 0, 0])
        assert.equal(home.widget.view.resizable, true)
        assert.equal(home.widget.view.fit, true)
        assert.equal(home.widget.view.centered, true)
      }
    }
  }
  const regularBar = await run({ family: 'large', parameter: 'bar', pad: false })
  assert.equal(regularBar.requests[0].url.searchParams.get('legendCount'), '15')
  const ipad = await run({ family: 'unrecognized', parameter: 'pie', pad: true })
  assert.equal(ipad.requests[0].url.searchParams.get('family'), 'medium')
  const large = await run({ family: 'large', parameter: 'donut bars', pad: false })
  assert.equal(large.requests[0].url.searchParams.get('h'), '1920')
})

test('Tall estimates portrait pixels for both rotations and leaves other widgets alone', async () => {
  for (const [width, height, scale, w, h] of [
    [375, 667, 2, 653, 1057], [667, 375, 2, 653, 1057], [430, 932, 3, 1122, 1818],
    [480, 1024, 3, 1200, 1944],
  ]) {
    const result = await run({
      family: 'large', pad: false, parameter: 'donut light bars tall', scale, screen: { width, height },
    })
    const params = result.requests[0].url.searchParams
    assert.deepEqual([+params.get('w'), +params.get('h')], [w, h])
    assert.equal(result.widget.backgroundColor.hex, '#ffffff')
    assert.equal(result.widget.view.image, 'fixture-image')
  }
  for (const [family, pad] of [['large', false], ['extraLarge', true], ['small', false], ['medium', false]]) {
    const result = await run({ family, pad, parameter: 'pie light' })
    assert.equal(result.widget.backgroundImage, 'fixture-image')
    assert.equal(result.widget.view, undefined)
  }
})

test('Tall HD changes the background size only on the iPhone Home Screen', async () => {
  for (const [scale, w, h] of [[2, 1280, 2072], [3, 1920, 3108], [4, 1920, 3108]]) {
    for (const chart of ['bar', 'pie', 'donut']) {
      const result = await run({ family: 'large', pad: false, scale, parameter: chart + ' dark bars tall  HD ', privateMode: true })
      const [req] = result.requests
      const params = req.url.searchParams
      assert.deepEqual([+params.get('w'), +params.get('h')], [w, h])
      assert.ok(w * h <= 6000000)
      assert.equal(req.headers.Authorization, 'Bearer fixture')
      assert.equal(params.get('legendCount'), chart === 'bar' ? '20' : null)
      assert.equal(params.get('rowBars'), '1')
      assert.equal(result.widget.backgroundImage, 'fixture-image')
      assert.equal(result.widget.view, undefined)
    }
  }
  const standard = await run({ family: 'large', parameter: 'donut tall hdtv natives', pad: false })
  assert.equal(standard.widget.view.image, 'fixture-image')
  for (const [family, pad] of [['small', false], ['medium', false], ['large', false], ['extraLarge', true]]) {
    const normal = await run({ family, pad, parameter: 'pie' })
    const hd = await run({ family, pad, parameter: 'pie hd' })
    assert.equal(hd.requests[0].url.href, normal.requests[0].url.href)
  }
  const preview = await run({ pad: false, choices: [0, 4, 2, 0, 0], parameter: 'tall hd native' })
  assert.equal(preview.requests[0].url.searchParams.get('h'), '1662')
})

const many = buildLanguageStats(Object.fromEntries(Array.from({ length: 22 }, (_, i) => ['Lang' + i, i + 1])))
function nodes(root) {
  return [root, ...(root.items ?? []).flatMap(nodes)]
}

test('native layouts honor size, theme, percentages, mini bars and segment count', async () => {
  for (const [family, barLimit, radialLimit, radialWithBars] of [
    ['small', 5, 0, 0], ['medium', 5, 5, 5], ['large', 15, 15, 7],
    ['tall', 20, 15, 15], ['extraLarge', 15, 15, 15],
  ]) {
    for (const chart of ['bar', 'pie', 'donut']) {
      for (const bars of [true, false]) {
        for (const light of [true, false]) {
          const parameter = [chart, light ? '白' : 'dark', bars ? 'bars' : '', 'hd', 'NaTiVe'].join(' ')
          const pad = family === 'extraLarge'
          const { widget, requests, menus, writes } = await run({
            parameter, family, privateMode: !light, pad, stats: many, screen: { width: pad ? 820 : 393, height: 852 },
          })
          const desc = family + ' ' + parameter
          assert.deepEqual(menus, [])
          assert.deepEqual(writes, [])
          assert.equal(requests.length, 1)
          const [req] = requests
          assert.equal(req.url.searchParams.get('format'), 'native')
          assert.equal(req.url.pathname, light ? '/api/chart' : '/api/private-widget')
          assert.equal(req.headers?.Authorization, light ? undefined : 'Bearer fixture')
          if (!light) assert.equal(req.onRedirect(), null)
          assert.equal(widget.backgroundColor.hex, light ? '#ffffff' : '#0d1117', desc)
          const bar = chart === 'bar'
          const count = bar ? barLimit : bars ? radialWithBars : radialLimit
          const mini = bar ? family !== 'small' : pad || (bars && ['large', 'tall'].includes(family))
          const digits = bar ? family === 'large' ? 2 : 1 : family === 'medium' ? 1 : 2
          const header = bar ? ['Axe0320'] : chart === 'donut' ? ['22', 'Languages'] : []
          const tree = nodes(widget)
          const tracks = tree.filter(n => n.backgroundColor?.hex === (light ? '#eaeef2' : '#21262d'))
          assert.equal(tracks.length, mini ? count : 0, desc)
          const expected = many.slice(0, count).map(x => [x.name, x.percent.toFixed(digits) + '%'])
          const twoColumns = !bar && !mini && ['large', 'tall'].includes(family)
          const mid = Math.ceil(count / 2)
          const rows = twoColumns ? expected.slice(0, mid).flatMap((v, i) => [v, expected[mid+i] ?? []]) : expected
          assert.deepEqual(widget.labels, [...header, ...rows.flat()], desc)
          const image = tree.find(n => n.backgroundImage).backgroundImage
          assert.equal(image.respectScreenScale, true)
          assert.equal(image.rects[0].color, widget.backgroundColor.hex)
          if (bar) {
            const sections = image.rects.slice(1)
            assert.equal(sections.length, many.length)
            assert.ok(sections.every(rect => rect.w > 0 && rect.x >= 0))
            assert.ok(Math.abs(sections.at(-1).x + sections.at(-1).w - image.size.width) < 1e-6)
          } else {
            assert.equal(image.fills.length, many.length)
            assert.equal(image.size.width, image.size.height)
          }
        }
      }
    }
  }
})

test('native follows changed ranks, language count, colors and bar widths together', async () => {
  const options = { family: 'large', parameter: 'donut bars tall native', pad: false }
  const first = (await run({ ...options, stats: buildLanguageStats({ TypeScript: 60, Python: 40 }) })).widget
  const next = (await run({ ...options, stats: buildLanguageStats({ TypeScript: 20, Python: 50, Go: 30 }) })).widget
  assert.deepEqual(first.labels, ['2', 'Languages', 'TypeScript', '60.00%', 'Python', '40.00%'])
  assert.deepEqual(next.labels, ['3', 'Languages', 'Python', '50.00%', 'Go', '30.00%', 'TypeScript', '20.00%'])
  const fills = next.items[0].items[0].backgroundImage.fills
  assert.equal(first.items[0].items[0].backgroundImage.fills[0], fills[2])
  for (const [i, row] of next.items.slice(1).entries()) {
    const [dot, name, bar] = row.items
    const fill = bar.items[0]
    assert.equal(name.value, row.labels[0])
    assert.equal(dot.backgroundColor.hex, fills[i])
    assert.equal(fill.backgroundColor.hex, fills[i])
    assert.ok(Math.abs(fill.size.width / bar.size.width - [0.5, 0.3, 0.2][i]) < 1e-9)
  }
})

test('native disk matches PNG slice angles without changing small percentages or long labels', async () => {
  const stats = Array.from({ length: 19 }, (_, i) => ({
    name: i === 1 ? 'W'.repeat(100) : 'Example ' + i, color: '#' + String(i).padStart(6, '0'),
    percent: i ? 0.01 : 99.82,
  }))
  const { widget } = await run({ family: 'extraLarge', pad: false, parameter: 'donut bars native', stats })
  assert.deepEqual(widget.labels, ['19', 'Languages', ...stats.slice(0, 15).flatMap(x => [x.name, x.percent.toFixed(2) + '%'])])
  assert.equal(widget.items[2].items[1].lineLimit, 1)
  const image = widget.items[0].items[0].backgroundImage
  assert.equal(image.cuts.length, stats.length)
  const r = image.size.width / 2
  let a = 0
  for (const [i, angle] of sliceAngles(stats).entries()) {
    assert.ok(Math.abs(image.cuts[i].x - r * (1 + Math.sin(a))) < 1e-8)
    assert.ok(Math.abs(image.cuts[i].y - r * (1 - Math.cos(a))) < 1e-8)
    a += angle
  }
})

test('native previews use the home renderer and leave Quick Look PNG-only', async () => {
  for (const [i, family] of ['small', 'medium', 'large', 'extraLarge'].entries()) {
    const pad = i === 3
    for (const [mode, chart] of ['bar', 'pie', 'donut'].entries()) {
      const preview = await run({ stats: many, pad, parameter: 'bar dark', choices: [0, i, 3 + mode, 1, 0] })
      const home = await run({ stats: many, pad, family, parameter: chart + ' light bars native' })
      assert.deepEqual(preview.presentations, [family])
      assert.deepEqual(preview.widget.labels, home.widget.labels)
      assert.equal(preview.requests[0].url.href, home.requests[0].url.href)
    }
  }
  for (const i of [3, 4]) {
    const cancelled = await run({ pad: false, choices: [0, i, -1] })
    assert.deepEqual(cancelled.menus.at(-1), ['Bar', 'Pie', 'Donut', 'Cancel'])
    assert.equal(cancelled.requests.length, 0)
  }
  assert.equal((await run({ choices: [0, 2, 5, 1, -1] })).requests.length, 0)
})

test('native handles 0 and 1 language without falling back to public data on private errors', async () => {
  for (const chart of ['bar', 'pie', 'donut']) {
    for (const stats of [[], buildLanguageStats({ Python: 10 })]) {
      const { widget } = await run({ family: 'medium', stats, parameter: chart + ' native' })
      assert.ok(!widget.labels.includes('N/A'))
      if (stats.length) assert.deepEqual(widget.labels.slice(-2), ['Python', '100.0%'])
    }
  }
  for (const statusCode of [401, 502]) {
    const failed = await run({ family: 'large', privateMode: true, statusCode, parameter: 'bar native' })
    assert.deepEqual(failed.widget.labels, ['N/A'])
    assert.equal(failed.requests.length, 1)
  }
})

test('Large expands short bar lists and keeps both columns aligned for odd counts', async () => {
  const sizes = []
  for (const count of [9, 11, 15]) {
    const stats = many.slice(0, count)
    const options = { stats, family: 'large', pad: false }
    const { widget } = await run({ ...options, parameter: 'native' })
    const rows = widget.items.slice(2)
    sizes.push(rows[0].size.height)
    assert.ok(rows.length * rows[0].size.height <= 270 * 393 * 0.87 / 342 + 1e-8)
    const donut = await run({ ...options, parameter: 'donut native' })
    const pairs = donut.widget.items.slice(1)
    assert.equal(pairs.length, Math.ceil(count / 2))
    for (const [i, pair] of pairs.entries()) {
      const [left, right] = pair.items
      assert.equal(left.labels[0], stats[i].name)
      assert.equal(right?.labels[0], stats[i + pairs.length]?.name)
      if (right) assert.equal(right.size.height, left.size.height)
    }
  }
  assert.ok(sizes[0] > sizes[1] && sizes[1] > sizes[2])
})
