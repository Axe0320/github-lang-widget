import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { initWasm, Resvg } from '@resvg/resvg-wasm'
import satori from 'satori'
import { buildRadialTree, isTall, RADIAL_SIZES } from './radialChart.js'
import { buildChartTree, THEMES } from './chartTree.js'

const FONT_PATH = path.join(process.cwd(), 'lib', 'fonts', 'Inter-Regular.ttf')
const WASM_PATH = path.join(process.cwd(), 'node_modules', '@resvg', 'resvg-wasm', 'index_bg.wasm')
let assets

function loadAssets() {
  assets ??= Promise.all([readFile(FONT_PATH), initWasm(readFile(WASM_PATH))])
  return assets
}

export function chartOptions(params) {
  const theme = params.get('theme') ?? 'dark'
  if (!Object.hasOwn(THEMES, theme)) return null

  const chart = params.get('chart') ?? 'bar'
  const family = params.get('family') ?? 'medium'
  if (!['bar', 'pie', 'donut'].includes(chart) || !Object.hasOwn(RADIAL_SIZES, family)) return null
  const radial = chart !== 'bar'
  const base = radial ? RADIAL_SIZES[family] : { width: 600, height: 400, limit: 6 }
  const rowBars = params.get('rowBars') ?? (radial ? '0' : '1')
  if (rowBars !== '0' && rowBars !== '1') return null

  const width = boundedNumber(params, 'w', base.width, 1, 4096, true)
  const height = boundedNumber(params, 'h', base.height, 1, 4096, true)
  const legendCount = boundedNumber(params, 'legendCount', base.limit, 0, 50, true)
  const boost = boundedNumber(params, 'boost', 1, 0.1, 4)
  const rowBarHeight = boundedNumber(params, 'rowBarHeight', 1, 0.1, 4)
  if ([width, height, legendCount, boost, rowBarHeight].includes(null)) return null
  if (width * height > 6_000_000) return null

  const options = { chart, family, width, height, boost, rowBarHeight, theme: THEMES[theme] }
  if (!radial) return { ...options, legendCount, rowBars: rowBars === '1' }
  const bars = family === 'extraLarge' || (family === 'large' && rowBars === '1')
  const limit = family === 'large' && bars && !isTall(family, width, height) ? 7 : base.limit
  return { ...options, legendCount: Math.min(limit, legendCount), rowBars: bars }
}

function boundedNumber(params, key, fallback, min, max, integer = false) {
  if (!params.has(key)) return fallback
  const raw = params.get(key)
  if (!/^\d+(?:\.\d+)?$/.test(raw)) return null
  const value = Number(raw)
  if (value < min || value > max || (integer && !Number.isInteger(value))) return null
  return value
}

export async function sendChart(response, owner, stats, options, cache, error) {
  const [fontData] = await loadAssets()
  // Render with local assets only, including when a language label has unsupported glyphs.
  const build = options.chart === 'bar' ? buildChartTree : buildRadialTree
  // Preserve the legacy red error bar without counting it as a language.
  if (options.chart === 'bar' && !stats.length) {
    stats = [{ name: error || 'No language data', percent: 100, color: '#f85149' }]
  }
  const svg = await satori(build({ owner, stats, error, ...options }), {
    width: options.width,
    height: options.height,
    fonts: [{ name: 'Inter', data: fontData, style: 'normal' }],
  })
  const renderer = new Resvg(svg)
  let rendered
  try {
    rendered = renderer.render()
    const png = Buffer.from(rendered.asPng())
    response.setHeader('Content-Type', 'image/png')
    response.setHeader('Cache-Control', cache)
    return response.status(200).send(png)
  } finally {
    rendered?.free()
    renderer.free()
  }
}
