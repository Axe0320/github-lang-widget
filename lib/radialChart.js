export const RADIAL_SIZES = {
  small: { width: 300, height: 300, limit: 0 },
  medium: { width: 640, height: 300, limit: 5 },
  large: { width: 640, height: 640, limit: 15 },
  extraLarge: { width: 1024, height: 640, limit: 15 },
}

// Dimensions in the reference canvas, prior to device scaling.
const layouts = {
  small: { gap: 0 },
  medium: { diameter: 272, gap: 24, legendWidth: 308, legendHeight: 260, font: 25 },
  large: { diameter: 300, gap: 20, legendWidth: 584, legendHeight: 280, font: 22 },
  largeBars: { diameter: 320, gap: 20, legendWidth: 584, legendHeight: 280, font: 26 },
  tall: { diameter: 530, gap: 36, legendWidth: 584, legendHeight: 390, font: 23 },
  extraLarge: { diameter: 448, gap: 32, legendWidth: 490, legendHeight: 590, font: 27 },
}

export function isTall(family, width, height) {
  return family === 'large' && height >= width * 1.5
}

function tallLayout(rows, rowBars) {
  if (!rowBars) return layouts.tall

  // Keep at least the regular Large row spacing. As the list grows,
  // reduce the diameter first, keeping the graph and list within 984px.
  const legendHeight = Math.max(layouts.tall.legendHeight, rows * 40)
  return {
    ...layouts.tall,
    legendHeight,
    diameter: Math.min(layouts.tall.diameter, 984 - layouts.tall.gap - legendHeight),
    font: rows > 9 ? 26 : 28,
  }
}

const TURN = 2 * Math.PI
const RADIUS = 150

// Reserve at most 12% of the circle for minimum slice sizes. Only the
// drawing weights change, leaving both the labels and row bars untouched.
export function sliceAngles(stats) {
  if (!stats.length) return []
  const minimum = Math.min(0.006, 0.12 / stats.length)
  const weights = stats.map(({ percent }) => Math.max(percent / 100, minimum))
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  return weights.map(weight => TURN * weight / total)
}

function disk(stats, donut, theme, size) {
  const point = angle => [RADIUS * (1 + Math.sin(angle)), RADIUS * (1 - Math.cos(angle))].join(' ')
  const circle = (r, fill) => ({ type: 'circle', props: { cx: RADIUS, cy: RADIUS, r, fill } })
  const shapes = []
  if (stats.length < 2) {
    shapes.push(circle(RADIUS, stats[0]?.color ?? theme.rowTrack))
  } else {
    // Paint straight, butt-ended strokes over the wedges. Thin the strokes
    // along with the minimum arc length when there are many languages.
    const strokeWidth = Math.min(1.7, 0.035 * TURN * RADIUS / stats.length)
    const lines = []
    let start = 0
    sliceAngles(stats).forEach((angle, i) => {
      const from = point(start)
      start += angle
      shapes.push({ type: 'path', props: {
        d: `M150 150 L${from} A150 150 0 ${angle > Math.PI ? 1 : 0} 1 ${point(start)} Z`,
        fill: stats[i].color,
      } })
      lines.push({ type: 'path', props: {
        d: `M150 150 L${from}`, stroke: theme.background, strokeWidth, strokeLinecap: 'butt',
      } })
    })
    shapes.push(...lines)
  }
  if (donut) shapes.push(circle(91, theme.background))
  return { type: 'svg', props: { width: size, height: size, viewBox: '0 0 300 300', children: shapes } }
}

function box(style, children) {
  return { type: 'div', props: { style: { display: 'flex', ...style }, children } }
}

function legendRow(stat, width, font, digits, rowBars, theme, rowBarHeight) {
  const { name, percent, color } = stat
  const children = [
    box({ width: font * 0.62, height: font * 0.62, borderRadius: '50%', backgroundColor: color }),
    box({
      marginLeft: font * 0.42, width: rowBars ? width * 0.34 : width - font * 5.25,
      whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: theme.legendName,
    }, name),
  ]
  if (rowBars) {
    children.push(box({
      flex: 1, marginLeft: font * 0.4, height: font * Math.min(0.8, 0.4 * rowBarHeight),
      borderRadius: font, backgroundColor: theme.rowTrack, overflow: 'hidden',
    }, box({ width: `${percent}%`, height: '100%', backgroundColor: color })))
  }
  children.push(box({
    marginLeft: 'auto', justifyContent: 'flex-end', width: font * (rowBars ? 4.65 : 4.2), color: theme.legendPercent,
  }, `${percent.toFixed(digits)}%`))
  return box({ width, alignItems: 'center', fontSize: font }, children)
}

export function buildRadialTree({
  chart, family, stats, theme, width, height, legendCount, rowBars, rowBarHeight, error,
}) {
  const canvas = {
    width, height, backgroundColor: theme.background, fontFamily: 'Inter',
    alignItems: 'center', justifyContent: 'center',
  }
  const base = RADIAL_SIZES[family]
  // Tall iPhone requests use the existing large API family so older
  // deployments can still return a centered chart on a portrait canvas.
  const tall = isTall(family, width, height)
  const scale = Math.min(width / base.width, height / (tall ? 1024 : base.height))
  if (error) return box(canvas, box({ fontSize: 18 * scale, color: '#f85149' }, error))

  const large = family === 'large'
  const donut = chart === 'donut'
  const visible = stats.slice(0, legendCount)
  const columns = large && !rowBars && visible.length > 1 ? 2 : 1
  const rows = Math.ceil(visible.length / columns)
  const layout = tall ? tallLayout(rows, rowBars) : layouts[large && rowBars ? 'largeBars' : family]
  const diameter = rows ? layout.diameter * scale : Math.min(width, height) * 0.94
  const graph = box({
    width: diameter, height: diameter, alignItems: 'center', justifyContent: 'center',
  }, [disk(stats, donut, theme, diameter)])
  if (donut) {
    graph.props.children.push(box({
      position: 'absolute', flexDirection: 'column', alignItems: 'center', color: theme.legendName,
    }, [
      box({ fontSize: diameter * 0.21 }, String(stats.length)),
      box({ fontSize: diameter * 0.078, color: theme.legendPercent }, stats.length === 1 ? 'Language' : 'Languages'),
    ]))
  }

  const children = [graph]
  if (rows) {
    const gap = 32 * scale
    const legendWidth = layout.legendWidth * scale
    const columnWidth = (legendWidth - (columns - 1) * gap) / columns
    const maxRowHeight = layout.legendHeight * scale / rows
    const font = family === 'extraLarge'
      ? Math.min(layout.font * scale, maxRowHeight * 0.61)
      : layout.font * scale
    const rowHeight = Math.min(maxRowHeight, font * 2.1)
    const list = []
    for (let col = 0; col < columns; col++) {
      const entries = visible.slice(col * rows, (col + 1) * rows)
      list.push(box({ flexDirection: 'column', height: rowHeight * rows }, entries.map(stat =>
        box({ height: rowHeight, alignItems: 'center' },
          legendRow(stat, columnWidth, font, family === 'medium' ? 1 : 2, rowBars, theme, rowBarHeight))
      )))
    }
    children.push(box({ columnGap: gap }, list))
  }

  return box({
    ...canvas, flexDirection: large ? 'column' : 'row',
    gap: layout.gap * scale,
  }, children)
}
