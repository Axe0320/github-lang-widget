import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildLanguageStats } from '../lib/chartTree.js'
import { buildRadialTree, sliceAngles } from '../lib/radialChart.js'
import { chartOptions, sendChart } from '../lib/renderChart.js'

const options = query => chartOptions(new URLSearchParams(query))
const stats = buildLanguageStats({
  TypeScript: 9999, Python: 200, ['W'.repeat(120)]: 100,
  ...Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`Lang ${i}`, 1])),
})

function labels(tree) {
  if (typeof tree === 'string') return [tree]
  const children = tree.props.children
  return children ? [children].flat().flatMap(labels) : []
}

async function png(stats, settings, error) {
  const response = {
    setHeader() {},
    status(code) { assert.equal(code, 200); return this },
    send(buffer) { return buffer },
  }
  const data = await sendChart(response, 'fixture', stats, settings, 'no-store', error)
  assert.equal(data.toString('hex', 0, 8), '89504e470d0a1a0a')
  assert.equal(data.readUInt32BE(16), settings.width)
  assert.equal(data.readUInt32BE(20), settings.height)
  return data
}

test('chart defaults, invalid input and legend caps', async () => {
  assert.deepEqual(options(''), options('chart=bar'))
  assert.deepEqual(await png(stats, options('')), await png(stats, options('chart=bar')))
  for (const query of ['chart=', 'chart=line', 'chart=Pie', 'family=unknown', 'family=constructor',
    'chart=pie&rowBars=true', 'chart=pie&legendCount=-1', 'chart=donut&theme=blue', 'chart=pie&w=4096&h=4096']) {
    assert.equal(options(query), null, query)
  }
  assert.equal(options('chart=pie').family, 'medium')
  assert.equal(options('chart=pie&family=large').rowBars, false)
  assert.equal(options('chart=pie&family=medium&legendCount=2').legendCount, 2)
  assert.equal(options('chart=pie&family=large&legendCount=50').legendCount, 15)
  assert.equal(options('chart=pie&family=large&legendCount=50&rowBars=1').legendCount, 7)
  assert.equal(options('chart=pie&family=extraLarge&legendCount=0').legendCount, 0)
})

test('every radial layout renders all slices with independent legend limits and precision', async () => {
  const layouts = [
    ['small', 300, 300, '1', false, 0],
    ['medium', 640, 300, '1', false, 5],
    ['large', 640, 640, '0', false, 15],
    ['large', 640, 640, '1', true, 7],
    ['extraLarge', 1024, 640, '0', true, 15],
  ]
  for (const chart of ['pie', 'donut']) {
    for (const [family, width, height, rowBars, bars, count] of layouts) {
      const settings = options({ chart, family, rowBars })
      assert.deepEqual([settings.width, settings.height, settings.rowBars], [width, height, bars])
      const tree = buildRadialTree({ ...settings, stats })
      const digits = family === 'medium' ? 1 : 2
      assert.deepEqual(labels(tree), [
        ...(chart === 'donut' ? ['18', 'Languages'] : []),
        ...stats.slice(0, count).flatMap(s => [s.name, s.percent.toFixed(digits) + '%']),
      ])
      const shapes = tree.props.children[0].props.children[0].props.children
      const slices = shapes.filter(s => s.type === 'path' && s.props.fill)
      assert.deepEqual(slices.map(s => s.props.fill), stats.map(s => s.color))
      assert.match(slices[0].props.d, /^M150 150 L150 0 A150 150 0 1 1 /)
      const lines = shapes.filter(s => s.props.stroke === settings.theme.background)
      assert.equal(lines.length, stats.length)
      assert.ok(lines.every(s => s.props.strokeWidth === lines[0].props.strokeWidth))
      const dark = await png(stats, settings)
      const light = await png(stats, options({ chart, family, rowBars, theme: 'light' }))
      assert.notDeepEqual(light, dark)
    }
  }
})

test('empty, single, few, extremely small and many slices', async () => {
  const settings = options('chart=donut&family=small&w=900&h=900')
  for (const count of [0, 1, 3, 500]) {
    const entries = Array.from({ length: count }, (_, i) =>
      ({ name: String(i), percent: 100 / count, color: '#123456' }))
    const tree = buildRadialTree({ ...settings, stats: entries })
    assert.equal(labels(tree)[0], String(count))
    await png(entries, settings)
  }
  assert.notDeepEqual(await png([], settings), await png([], settings, 'Load failed'))
  const tiny = buildLanguageStats({ Python: 999999, Go: 1 })
  const copy = structuredClone(tiny)
  const angles = sliceAngles(tiny)
  assert.ok(angles[1] > 0.03)
  assert.deepEqual(tiny, copy)
  const many = sliceAngles([{ percent: 100 }, ...Array(500).fill({ percent: 1e-8 })])
  assert.ok(many.every(angle => angle > 0))
  assert.ok(many[0] > 0.88 * Math.PI * 2)
  assert.ok(Math.abs(many.reduce((a, b) => a + b) - Math.PI * 2) < 1e-10)
})

test('tall charts fit up to 15 rows without reducing the regular Large line spacing', async () => {
  for (const chart of ['pie', 'donut']) {
    const params = { chart, family: 'large', w: 640, rowBars: '1' }
    assert.equal(options({ ...params, h: 959 }).legendCount, 7)
    assert.equal(options({ ...params, h: 960 }).legendCount, 15)
    assert.equal(options({ ...params, h: 1037, legendCount: 7 }).legendCount, 7)
    const settings = options({ ...params, h: 1037 })
    let lastDiameter = Infinity
    for (const count of [7, 11, 12, 15, 18]) {
      const tree = buildRadialTree({ ...settings, stats: stats.slice(0, count) })
      const [graph, legend] = tree.props.children
      const diameter = graph.props.style.width
      const rows = legend.props.children[0].props.children
      assert.equal(rows.length, Math.min(count, 15))
      assert.equal(labels(tree).filter(s => s.endsWith('%')).length, rows.length)
      assert.ok(diameter <= lastDiameter && diameter >= 320)
      lastDiameter = diameter
      const rowHeight = rows[0].props.style.height
      assert.ok(rowHeight >= 40)
      assert.ok(diameter + tree.props.style.gap + rowHeight * rows.length <= 984)
    }
    for (const rowBars of ['1', '0']) {
      const scaled = options({ ...params, w: 1200, h: 1944, rowBars })
      const tree = buildRadialTree({ ...scaled, stats })
      assert.equal(tree.props.children[1].props.children.length, rowBars === '1' ? 1 : 2)
      assert.equal(labels(tree).filter(s => s.endsWith('%')).length, 15)
      await png(stats, scaled)
    }
  }
})
