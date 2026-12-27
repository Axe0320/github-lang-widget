import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

const script = await readFile(new URL('../scriptable/widget-body.js', import.meta.url), 'utf8')

async function run({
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
    Color: class { constructor(hex) { this.hex = hex } },
    Keychain: { contains: () => true, get: () => 'fixture', set: (...args) => writes.push(args) },
    Request: class {
      constructor(url) { this.url = new URL(url); requests.push(this) }
      response = { statusCode: 200 }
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
    ListWidget: class {
      setPadding(...values) { this.padding = values }
      addImage(image) {
        this.view = {
          image,
          applyFittingContentMode() { this.fit = true },
          centerAlignImage() { this.centered = true },
        }
        return this.view
      }
      presentSmall() { presentations.push('small') }
      presentMedium() { presentations.push('medium') }
      presentLarge() { presentations.push('large') }
      presentExtraLarge() {
        if (failXL) throw new Error('Unavailable')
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
