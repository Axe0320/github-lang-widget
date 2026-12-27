import { DEFAULT_OWNER, OWNER_PATTERN } from '../lib/githubData.js'
import { json, LOAD_ERROR, PUBLIC_CACHE, query, requireGet } from '../lib/http.js'
import { buildLanguageStats } from '../lib/chartTree.js'
import { getPublicTotals } from '../lib/publicTotals.js'
import { chartOptions, sendChart } from '../lib/renderChart.js'

export default async function handler(request, response) {
  if (!requireGet(request, response)) return
  const params = query(request)
  const owner = params.get('owner') || DEFAULT_OWNER
  const options = chartOptions(params)
  if (!OWNER_PATTERN.test(owner) || !options) {
    return json(response, 400, { error: 'Invalid chart parameters' })
  }

  let stats = []
  let error
  try {
    stats = buildLanguageStats(await getPublicTotals(owner))
  } catch {
    console.warn('Public GitHub language aggregation failed')
    error = LOAD_ERROR
  }

  if (params.get('format') === 'native') {
    if (error) return json(response, 502, { error })
    return json(response, 200, { stats }, stats.length ? PUBLIC_CACHE : 'no-store')
  }

  try {
    const cache = stats.length ? PUBLIC_CACHE : 'no-store'
    return await sendChart(response, owner, stats, options, cache, error)
  } catch {
    console.warn('Public chart rendering failed')
    return json(response, 500, { error: 'Failed to render chart' })
  }
}
