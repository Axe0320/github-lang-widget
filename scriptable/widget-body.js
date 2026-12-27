// For Private mode, paste this entire file into a Scriptable script directly.
const API_ORIGIN = "https://github-lang-widget.vercel.app"
const OWNER = "Axe0320"
const INCLUDE_PRIVATE = false
const SHOW_PRIVATE_ON_LOCK_SCREEN = false
const KEYCHAIN_KEY = `github-lang-widget:${API_ORIGIN}`

async function setAccessKey() {
  const prompt = new Alert()
  prompt.title = "Widget access key"
  prompt.addSecureTextField("Access key")
  prompt.addAction("Save")
  prompt.addCancelAction("Cancel")
  if (await prompt.presentAlert() === 0) {
    const key = prompt.textFieldValue(0).trim()
    if (key) Keychain.set(KEYCHAIN_KEY, key)
  }
}

function widgetRequest(path, usePrivate = false) {
  if (!/^https:\/\/[a-z0-9.-]+$/i.test(API_ORIGIN)) throw new Error("Invalid API origin")
  const request = new Request(API_ORIGIN + path)
  if (usePrivate) {
    if (!Keychain.contains(KEYCHAIN_KEY)) {
      throw new PreviewError("この URL のキーが未登録です。Set access key を実行してください。")
    }
    const key = Keychain.get(KEYCHAIN_KEY)
    request.headers = { Authorization: `Bearer ${key}` }
    request.onRedirect = () => null
  }
  return request
}

class PreviewError extends Error {}

function imageRequestError(request, resource = "PNG") {
  const status = request.response?.statusCode
  const headers = Object.entries(request.response?.headers || {})
  const contentType = headers.find(([name]) => name.toLowerCase() === "content-type")?.[1] || ""
  if (((status === 401 || status === 403) && /text\/html/i.test(contentType)) ||
      (status >= 300 && status < 400)) {
    return new PreviewError(`Vercel のログイン保護で止まりました（HTTP ${status}）。`)
  }
  if (status === 401) {
    return new PreviewError("ウィジェット専用キーが拒否されました（HTTP 401）。")
  }
  if (status === 503) {
    return new PreviewError("このデプロイの Private 集計用設定が不足しています（HTTP 503）。")
  }
  if (status === 502) {
    return new PreviewError("Vercel は応答しましたが、GitHub の集計に失敗しました（HTTP 502）。")
  }
  return new PreviewError(status
    ? `${resource} を取得できませんでした（HTTP ${status}）。`
    : "サーバーから応答を取得できませんでした。URL と通信状態を確認してください。")
}

// Home Screen / iPad widget sizes: rendered via the PNG chart from api/chart.js.
// The bar itself always shows the same overall breakdown; legendCount controls
// how many per-language text rows are listed below it (0 = bar only). rowBars
// adds my-intro's per-language mini bar next to each row — off on small,
// where there isn't enough width to spare for it. boost thickens the bar and
// enlarges the legend text/dots/rows on top of the usual size-based scaling —
// tuned per family since how much empty space is left varies a lot by size
// (api/chart.js automatically caps it back down if a row count wouldn't fit,
// so these can stay generous). rowBarHeight thickens just the per-row mini
// bar on top of that.
const IMAGE_SIZE_MAP = {
  small: { w: 300, h: 300, legendCount: 5, rowBars: false, boost: 1.7, rowBarHeight: 1 },
  medium: { w: 640, h: 300, legendCount: 5, rowBars: true, boost: 1.6, rowBarHeight: 1.8 },
  large: { w: 640, h: 640, legendCount: 15, rowBars: true, boost: 1.15, rowBarHeight: 1 },
  extraLarge: { w: 1024, h: 640, legendCount: 15, rowBars: true, boost: 1.05, rowBarHeight: 1 }, // iPad Home Screen only
}

// Lock Screen widgets: iOS forces these to render monochrome/tinted, so an
// image chart would just look like a gray blob. Fall back to plain text.
const ACCESSORY_FAMILIES = new Set([
  "accessoryCircular",
  "accessoryRectangular",
  "accessoryInline",
])

const LIGHT_WORDS = new Set(["light", "white", "白", "ホワイト", "ライト"])
function parseParameter(parameter) {
  const words = (parameter || "").trim().toLowerCase().split(/\s+/)
  return {
    chart: words.find(word => ["bar", "pie", "donut"].includes(word)) || "bar",
    theme: words.some(word => LIGHT_WORDS.has(word)) ? "light" : "dark",
    bars: words.includes("bars"),
    native: words.includes("native"),
  }
}

async function fetchTopLanguage() {
  if (INCLUDE_PRIVATE && SHOW_PRIVATE_ON_LOCK_SCREEN) {
    const request = widgetRequest("/api/private-widget?format=top", true)
    const data = await request.loadJSON()
    if (request.response.statusCode !== 200) throw new Error("Widget unavailable")
    return data.top
  }

  const request = widgetRequest(`/api/data?owner=${encodeURIComponent(OWNER)}`)
  const { totals } = await request.loadJSON()
  if (request.response.statusCode !== 200) throw new Error("Widget unavailable")
  const entries = Object.entries(totals).sort((a, b) => b[1] - a[1])
  if (entries.length === 0) return null
  const total = entries.reduce((sum, [, bytes]) => sum + bytes, 0)
  const [name, bytes] = entries[0]
  return { name, percent: (bytes / total) * 100 }
}

async function createAccessoryWidget(family) {
  const widget = new ListWidget()
  const top = await fetchTopLanguage().catch(() => null)
  const text = top ? `${top.name} ${top.percent.toFixed(0)}%` : "N/A"

  if (family === "accessoryInline") {
    widget.addText(text)
    return widget
  }

  const label = widget.addText("Top Lang")
  label.font = Font.systemFont(11)
  widget.addSpacer(4)
  const value = widget.addText(text)
  value.font = Font.boldSystemFont(family === "accessoryCircular" ? 14 : 18)
  return widget
}

// Native legend dimensions in points. The chart and legend share one
// ordered set of stats, even when the list shows only the top languages.
function nativeLayout(family, chart, bars, count) {
  if (chart === "bar") {
    // Use up to 270pt for the Large list. Keep full capacity for 15 rows.
    const largePitch = Math.min(25, 270 / Math.max(1, Math.min(count, 15)))
    const layout = {
      small:      { pitch: 19, font: 11 },
      medium:     { pitch: 19, font: 12 },
      large:      { pitch: largePitch, font: Math.min(14, largePitch * 2 / 3) },
      tall:       { pitch: 23, font: 14 },
      extraLarge: { pitch: 16, font: 11 },
    }[family]
    return {
      ...layout, mini: family !== "small", digits: family === "large" ? 2 : 1,
      limit: family === "tall" ? 20 : IMAGE_SIZE_MAP[family].legendCount,
    }
  }
  const pitch = Math.min(25, 267 / Math.max(1, Math.min(count, 15)))
  const layout = {
    small:      { limit: 0, diameter: 143 },
    medium:     { limit: 5, diameter: 134, pitch: 25, font: 12.5, digits: 1 },
    large: bars
      ? { limit: 7, diameter: 162, pitch: 20, font: 13, mini: true }
      : { limit: 15, diameter: 155, pitch: 18, font: 11.5, columns: true },
    tall: bars
      ? { limit: 15, diameter: Math.min(268, 499 - Math.min(count, 15)*21), pitch: 21, font: 14, mini: true }
      : { limit: 15, diameter: 268, pitch: 26, font: 12, columns: true },
    extraLarge: { limit: 15, diameter: 238, pitch, font: Math.min(15, pitch*0.69), mini: true },
  }[family]
  return { digits: 2, ...layout }
}

// Scriptable does not expose the exact widget frame. Scale the reference
// layout by the short screen edge and leave the outer spacers flexible.
function nativeWidget(family, { chart, theme, bars }, stats) {
  const screen = Device.screenSize()
  const short = Math.min(screen.width, screen.height)
  const s = Device.isPhone() ? Math.min(400, short * 0.87) / 342 : Math.min(1, short / 820)
  const small = family === "small"
  const medium = family === "medium"
  const tall = family === "tall"
  const xl = family === "extraLarge"
  const bar = chart === "bar"
  const donut = chart === "donut"
  const light = theme === "light"
  const bg = new Color(light ? "#ffffff" : "#0d1117")
  const fg = new Color(light ? "#1f2328" : "#e6edf3")
  const muted = new Color(light ? "#57606a" : "#8b949e")
  const track = new Color(light ? "#eaeef2" : "#21262d")

  const { mini, limit, columns, pitch, font, digits, diameter } = nativeLayout(family, chart, bars, stats.length)
  const list = stats.slice(0, limit)
  const w = new ListWidget()
  w.backgroundColor = bg
  const x = small ? (bar ? 9 : 4) : medium ? 11 : 15
  const y = small || medium ? 5 : 10
  w.setPadding(y*s, x*s, y*s, x*s)
  w.spacing = 0

  function label(parent, value, size, color) {
    const t = parent.addText(value)
    t.font = Font.systemFont(size*s)
    t.textColor = color
    t.lineLimit = 1
    t.minimumScaleFactor = 0.72
  }

  function box(parent, width, height, color) {
    const b = parent.addStack()
    b.size = new Size(width*s, height*s)
    b.cornerRadius = height*s/2
    b.backgroundColor = color
    b.addSpacer()
  }

  function legend(parent, entries, rowWidth = 0) {
    const barWidth = xl && bar ? 330 : xl ? 102 : 121
    const h = bar && medium ? 8 : pitch < 19 ? 5 : 6
    for (const { name, percent, color } of entries) {
      const row = parent.addStack()
      row.centerAlignContent()
      row.size = new Size(rowWidth*s, pitch*s)
      const ink = new Color(color)
      const dot = Math.round(font * 0.64)
      box(row, dot, dot, ink)
      row.addSpacer((small || columns ? 4 : 6)*s)
      label(row, name, font, fg)
      row.addSpacer()
      if (mini) {
        const line = row.addStack()
        line.size = new Size(barWidth*s, h*s)
        line.backgroundColor = track
        line.cornerRadius = h*s/2
        if (percent > 0) box(line, Math.max(1, barWidth*percent/100), h, ink)
        line.addSpacer()
      }
      const right = row.addStack()
      right.size = new Size((mini ? 4.5 : 4.05)*font*s, 0)
      right.addSpacer()
      label(right, percent.toFixed(digits) + "%", font, muted)
    }
  }

  function canvas(width, height) {
    const ctx = new DrawContext()
    ctx.size = new Size(width, height)
    ctx.respectScreenScale = true
    ctx.setFillColor(bg)
    // Cover the last pixel even if the frame ends between physical pixels.
    ctx.fillRect(new Rect(0, 0, width + 1, height + 1))
    return ctx
  }

  function overview() {
    const width = (small ? 134 : xl ? 550 : 304)*s
    const height = (small || medium ? 10 : 14)*s
    const ctx = canvas(width, height)
    const gaps = stats.length - 1
    const gap = gaps > 0 ? Math.min(s, width*0.1/gaps) : 0
    const weights = stats.map(item => Math.max(item.percent, 0.6))
    const total = weights.reduce((a, b) => a+b, 0)
    let start = 0
    stats.forEach((item, i) => {
      const length = (width - gap*gaps)*weights[i]/total
      ctx.setFillColor(new Color(item.color))
      ctx.fillRect(new Rect(start, 0, length, height))
      start += length + gap
    })
    const strip = w.addStack()
    strip.size = new Size(width, height)
    strip.cornerRadius = height/2
    strip.backgroundImage = ctx.getImage()
    strip.addSpacer()
  }

  function disk(parent, size) {
    const d = size*s
    const ctx = canvas(d, d)
    drawDisk(ctx, stats, d, bg, track, donut)
    const ring = parent.addStack()
    ring.size = new Size(d, d)
    ring.backgroundImage = ctx.getImage()
    ring.layoutVertically()
    ring.addSpacer()
    if (!donut) return
    for (const [value, ratio, color] of [
      [String(stats.length), 0.21, fg],
      [stats.length === 1 ? "Language" : "Languages", 0.078, muted],
    ]) {
      const line = ring.addStack()
      line.addSpacer()
      label(line, value, ratio*size, color)
      line.addSpacer()
    }
    ring.addSpacer()
  }

  w.addSpacer()
  if (bar) {
    label(w, OWNER, small ? 10 : 12, muted)
    w.addSpacer((small || medium ? 5 : 8)*s)
    if (stats.length) overview()
    else label(w, "No language data", 11, muted)
    w.addSpacer((small || medium ? 7 : 10)*s)
    legend(w, list)
  } else if (medium || xl) {
    const split = w.addStack()
    split.centerAlignContent()
    disk(split, diameter)
    split.addSpacer((medium ? 12 : 24)*s)
    const side = split.addStack()
    side.layoutVertically()
    legend(side, list)
  } else {
    const top = w.addStack()
    top.addSpacer()
    disk(top, diameter)
    top.addSpacer()
    if (list.length) w.addSpacer((tall ? 16 : 10)*s)
    if (columns && list.length > 1) {
      // One horizontal stack per pair keeps both labels on the same baseline.
      const count = Math.ceil(list.length / 2)
      for (let i = 0; i < count; i++) {
        const pair = w.addStack()
        legend(pair, [list[i]], 148)
        if (i + count < list.length) {
          pair.addSpacer(12*s)
          legend(pair, [list[i + count]], 148)
        } else {
          pair.addSpacer(160*s)
        }
      }
    } else {
      legend(w, list)
    }
  }
  w.addSpacer()
  return w
}

// Match the PNG minimum angles without changing any numeric percentages.
function drawDisk(ctx, stats, d, bg, track, donut) {
  const r = d / 2
  const center = new Point(r, r)
  const edge = a => new Point(r + r * Math.sin(a), r - r * Math.cos(a))
  const weights = stats.map(({ percent }) => Math.max(percent, Math.min(0.6, 12 / stats.length)))
  const total = weights.reduce((a, b) => a + b, 0)
  const lines = new Path()
  let a = 0
  if (stats.length < 2) {
    ctx.setFillColor(stats.length ? new Color(stats[0].color) : track)
    ctx.fillEllipse(new Rect(0, 0, d, d))
  } else {
    stats.forEach(({ color }, i) => {
      const arc = 2 * Math.PI * weights[i] / total
      const n = Math.ceil(arc * 32)
      const path = new Path()
      path.move(center)
      for (let k = 0; k <= n; k++) path.addLine(edge(a + arc * k / n))
      path.addLine(center)
      ctx.addPath(path)
      ctx.setFillColor(new Color(color))
      ctx.fillPath()
      lines.move(center)
      lines.addLine(edge(a))
      a += arc
    })
    ctx.setStrokeColor(bg)
    ctx.setLineWidth(d * Math.min(1.7 / 300, 0.035 * Math.PI / stats.length))
    ctx.addPath(lines)
    ctx.strokePath()
  }
  if (!donut) return
  ctx.setFillColor(bg)
  ctx.fillEllipse(new Rect(d * 0.197, d * 0.197, d * 0.606, d * 0.606))
}

async function loadNativeStats() {
  const path = INCLUDE_PRIVATE
    ? "/api/private-widget?format=native"
    : "/api/chart?owner=" + encodeURIComponent(OWNER) + "&format=native"
  const request = widgetRequest(path, INCLUDE_PRIVATE)
  let data
  try {
    data = await request.loadJSON()
  } catch {
    throw imageRequestError(request, "言語データ")
  }
  if (request.response?.statusCode !== 200 || !Array.isArray(data?.stats)) {
    throw imageRequestError(request, "言語データ")
  }
  return data.stats
}

async function createHomeWidget(family, options) {
  const { chart, theme, bars } = options
  // Keep iPad Extra Large landscape. On iPhone an unrecognized Home Screen
  // family may be the tall size. Never send an unknown family to the API.
  const known = Object.keys(IMAGE_SIZE_MAP).includes(family)
  const tall = family === "tall" || (config.runsInWidget && (
    /(?:^|\s)tall(?:\s|$)/i.test(args.widgetParameter || "") ||
    ((!known || family === "extraLarge") && Device.isPhone?.())
  ))
  if (options.native) {
    const layout = tall ? "tall" : known ? family : "medium"
    return nativeWidget(layout, options, await loadNativeStats())
  }
  if (tall) family = "large"
  else if (!known) family = "medium"
  const { w, h, legendCount, rowBars, boost, rowBarHeight } = tall
    ? { ...IMAGE_SIZE_MAP.large, w: 400, h: 648, legendCount: 20, boost: 1.35 }
    : IMAGE_SIZE_MAP[family]
  // A flat "2x" undersells 3x devices (iPhone Pro/Pro Max, older Plus models),
  // where the image comes back lower-resolution than the screen can actually
  // show. Device.screenScale() gives the real per-device pixel density (2 or
  // 3) instead of guessing.
  const pixelScale = Device.screenScale()
  const onTallPhone = tall && Device.isPhone?.()
  const hd = onTallPhone && config.runsInWidget &&
    /(?:^|\s)hd(?:\s|$)/i.test(args.widgetParameter || "")
  const phoneTall = onTallPhone && !hd
  // Scriptable exposes screen size, not the widget frame. Estimate the
  // portrait width from the Home Screen and keep the chart aspect ratio.
  let width = w
  if (phoneTall) {
    const screen = Device.screenSize()
    width = Math.min(w, Math.min(screen.width, screen.height) * 0.87)
  }
  const scale = hd ? Math.min(pixelScale, 3) : pixelScale
  const reqW = Math.round((hd ? 640 : width) * scale)
  const reqH = Math.round((hd ? 1036 : width * h / w) * scale)
  const endpoint = INCLUDE_PRIVATE
    ? "/api/private-widget?format=png"
    : `/api/chart?owner=${encodeURIComponent(OWNER)}`
  // Keep legacy bar URLs intact. The API applies the radial legend limits
  // and fixed bar settings for the selected family.
  const radialBars = family === "extraLarge" || (family === "large" && bars)
  const layout = chart === "bar"
    ? `legendCount=${legendCount}&theme=${theme}&rowBars=${rowBars ? 1 : 0}&boost=${boost}&rowBarHeight=${rowBarHeight}`
    : `chart=${chart}&family=${family}&theme=${theme}&rowBars=${radialBars ? 1 : 0}`
  const url = `${endpoint}&w=${reqW}&h=${reqH}&${layout}`
  const request = widgetRequest(url, INCLUDE_PRIVATE)
  let image
  try {
    image = await request.loadImage()
  } catch {
    throw imageRequestError(request)
  }
  if (request.response?.statusCode !== 200) throw imageRequestError(request)

  const widget = new ListWidget()
  if (phoneTall && config.runsInWidget) {
    widget.setPadding(0, 0, 0, 0)
    widget.backgroundColor = new Color(theme === "light" ? "#ffffff" : "#0d1117")
    const view = widget.addImage(image)
    view.resizable = true
    view.applyFittingContentMode()
    view.centerAlignImage()
  } else {
    widget.backgroundImage = image
  }
  return widget
}

async function createWidget() {
  const family = config.widgetFamily || "medium"
  if (ACCESSORY_FAMILIES.has(family)) {
    return createAccessoryWidget(family)
  }
  return createHomeWidget(family, parseParameter(args.widgetParameter))
}

async function choose(title, labels) {
  const menu = new Alert()
  menu.title = title
  for (const label of labels) menu.addAction(label)
  menu.addCancelAction("Cancel")
  return menu.presentAlert()
}

const PREVIEW_SIZES = [
  { label: "Small", family: "small", method: "presentSmall" },
  { label: "Medium", family: "medium", method: "presentMedium" },
  { label: "Large", family: "large", method: "presentLarge" },
  { label: "Extra Large", family: "extraLarge", method: "presentExtraLarge" },
  { label: "Tall (iPhone)", family: "tall" },
]

async function preview() {
  const action = await choose("GitHub Lang Widget", INCLUDE_PRIVATE ? ["Preview", "Set access key"] : ["Preview"])
  if (INCLUDE_PRIVATE && action === 1) return setAccessKey()
  if (action !== 0) return

  const size = await choose("Widget size", PREVIEW_SIZES.map(item => item.label))
  if (size < 0) return
  const { family, method } = PREVIEW_SIZES[size]
  // Quick Look can present a PNG but cannot present a native ListWidget.
  const canPresentXL = family === "extraLarge" && Device.isPad() &&
    parseInt(Device.systemVersion(), 10) >= 15
  const labels = ["Bar", "Pie", "Donut"]
  if (family !== "tall" && (family !== "extraLarge" || canPresentXL)) {
    labels.push("Bar (Native)", "Pie (Native)", "Donut (Native)")
  }
  const mode = await choose("Chart", labels)
  if (mode < 0 || mode >= labels.length) return
  const chart = ["bar", "pie", "donut"][mode % 3]
  const native = mode >= 3
  const theme = ["dark", "light"][await choose("Background", ["Dark", "Light"])]
  if (!theme) return
  let bars = false
  if ((family === "large" || family === "tall") && chart !== "bar") {
    const choice = await choose("Individual bars", ["Show bars", "Hide bars"])
    if (choice < 0) return
    bars = choice === 0
  }

  const widget = await createHomeWidget(family, { chart, theme, bars, native })
  if (family === "tall") return QuickLook.present(widget.backgroundImage)
  if (family !== "extraLarge") return widget[method]()
  if (canPresentXL && typeof widget.presentExtraLarge === "function") {
    try {
      return await widget.presentExtraLarge()
    } catch {
      // Some Scriptable/iPadOS combinations cannot present this family.
    }
  }
  if (native) throw new PreviewError("Extra Large のネイティブ表示は対応する iPad のホーム画面で確認してください。")
  await QuickLook.present(widget.backgroundImage)
}

async function main() {
  try {
    if (!config.runsInWidget) return await preview()
    Script.setWidget(await createWidget())
  } catch (error) {
    if (config.runsInWidget) {
      const fallback = new ListWidget()
      fallback.addText("N/A")
      Script.setWidget(fallback)
      return
    }
    const alert = new Alert()
    alert.title = "プレビューを取得できません"
    alert.message = error instanceof PreviewError ? error.message : "ウィジェットの設定を確認してください。"
    alert.addAction("OK")
    await alert.presentAlert()
  }
}

;(async () => {
  try {
    await main()
  } finally {
    Script.complete()
  }
})()
