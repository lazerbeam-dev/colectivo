// Road routing via OSRM (OpenStreetMap data). The public demo server is fine
// for development; point VUE_APP_OSRM_URL at our own instance for production.
const OSRM_URL = process.env.VUE_APP_OSRM_URL || 'https://router.project-osrm.org'

// Route along roads through [[lat, lng], ...] in order. Returns [[lat, lng], ...].
export async function routeThrough(latlngs) {
  if (latlngs.length < 2) throw new Error('need at least a start and an end')
  const coords = latlngs.map(([lat, lng]) => `${lng},${lat}`).join(';')
  const res = await fetch(`${OSRM_URL}/route/v1/driving/${coords}?overview=full&geometries=geojson`)
  const data = await res.json()
  if (data.code !== 'Ok') throw new Error(data.message || data.code)
  return data.routes[0].geometry.coordinates.map(([lng, lat]) => [lat, lng])
}

function metres(a, b) {
  const k = Math.cos((a[0] + b[0]) / 2 * Math.PI / 180)
  return Math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * k)
}

// Distance (m) from p to segment a-b, flat-earth approximation
function segmentMetres(p, a, b) {
  const k = Math.cos(p[0] * Math.PI / 180) * 111320
  const ax = (a[1] - p[1]) * k, ay = (a[0] - p[0]) * 111320
  const bx = (b[1] - p[1]) * k, by = (b[0] - p[0]) * 111320
  const dx = bx - ax, dy = by - ay
  const t = dx === 0 && dy === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy)))
  return Math.hypot(ax + t * dx, ay + t * dy)
}

// Douglas-Peucker: keep only the points needed to stay within `tolerance`
// metres of the line. Used to turn a saved route into a few draggable
// waypoints. Grows the tolerance until there are at most maxPoints.
export function simplify(points, tolerance = 40, maxPoints = 40) {
  if (points.length <= 2) return points.slice()
  const keep = new Uint8Array(points.length)
  keep[0] = keep[points.length - 1] = 1
  const stack = [[0, points.length - 1]]
  while (stack.length) {
    const [first, last] = stack.pop()
    let worst = 0, index = -1
    for (let i = first + 1; i < last; i++) {
      const d = segmentMetres(points[i], points[first], points[last])
      if (d > worst) { worst = d; index = i }
    }
    if (worst > tolerance) {
      keep[index] = 1
      stack.push([first, index], [index, last])
    }
  }
  const out = points.filter((_, i) => keep[i])
  return out.length > maxPoints ? simplify(points, tolerance * 1.5, maxPoints) : out
}

// Where a new waypoint p should go in [start, ...waypoints, end] so the route
// makes the smallest detour to reach it. Returns an index into the waypoints
// list (0 = right after start).
export function waypointInsertIndex(start, waypoints, end, p) {
  const chain = [start, ...waypoints, end]
  let best = 0
  let bestCost = Infinity
  for (let i = 0; i < chain.length - 1; i++) {
    const cost = metres(chain[i], p) + metres(p, chain[i + 1]) - metres(chain[i], chain[i + 1])
    if (cost < bestCost) { bestCost = cost; best = i }
  }
  return best
}
