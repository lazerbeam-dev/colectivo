// Journey planner: "how do I get from A to B by colectivo?"
//
// Every route direction is sampled into points ~SAMPLE_M apart. Colectivos
// stop on request, so you can board or get off at any of them. A trip is:
// walk -> wait -> ride -> (walk -> wait -> ride)* -> walk, and we search for
// the quickest one with Dijkstra. All times are estimates:
//   walking       4.5 km/h on the straight line x WALK_DETOUR (streets aren't straight)
//   riding        ~20 km/h on town routes, ~55 km/h on long intercity runs
//   waiting       half the frequency if riders have told us it, else a guess
//   changing      a flat penalty on top, so it doesn't suggest five changes to save two minutes
// Stations of stops-only routes can be reached by a short taxi at either end.
// A route can override these: `speedKmh`, `defaultWaitMin`, and `stopsOnly`
// (buses and trains that only pick up and drop off at their listed stops).

const SAMPLE_M = 250
const WALK_KMH = 4.5
const WALK_DETOUR = 1.3
const MAX_WALK_END_M = 1500      // furthest we'll walk to the first / from the last colectivo
const MAX_WALK_CHANGE_M = 400    // furthest we'll walk between two colectivos
const MAX_WALK_STATION_M = 1500  // ...but stepping off a coach or train, you'll walk across town
const CHANGE_PENALTY_MIN = 5
const TOWN_KMH = 20
const INTERCITY_KMH = 55
const INTERCITY_ROUTE_KM = 30    // longer routes count as intercity
const DEFAULT_WAIT_TOWN_MIN = 8
const DEFAULT_WAIT_INTERCITY_MIN = 15
const CACHE_MS = 60 * 1000
const CELL_DEG = 0.005           // spatial grid cell (~500 m)
// Stations (of stops-only routes, e.g. Tren Maya) are often outside town:
// allow a short taxi to or from them at the start and end of a trip.
const TAXI_MAX_M = 8000
const TAXI_KMH = 30
const TAXI_WAIT_MIN = 10
// Taxis are the fallback, not the plan: the search treats one as this many
// minutes worse than it is, so a colectivo wins unless the taxi is much faster.
const TAXI_PENALTY_MIN = 20
// Zig-zag guards. A ride that passes much closer to your destination than
// where it drops you means "ride past it and come back" - drop the trip.
// MAX_DETOUR is a loose backstop on total riding vs the straight line (coastal
// roads legitimately run ~2x).
const OVERSHOOT_M = 15000
const MAX_DETOUR = 3
// Alternatives must be within this factor of the best trip's time, and sane
const MAX_ALT_FACTOR = 1.5
const MAX_CHANGES = 3
const AT_STOP_M = 300            // a stops-only route can be boarded within this of a listed stop

function metres(a, b) {
  const k = Math.cos((a[0] + b[0]) / 2 * Math.PI / 180)
  return Math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * k)
}
const walkMin = m => (m * WALK_DETOUR) / (WALK_KMH * 1000) * 60
const taxiMin = m => TAXI_WAIT_MIN + (m * WALK_DETOUR) / (TAXI_KMH * 1000) * 60

// ---------- graph ----------

function sample(points) {
  // keep the first point, then one every SAMPLE_M along the line, then the last
  const out = [{ p: points[0], at: 0, i: 0 }]
  let along = 0
  let sinceLast = 0
  for (let i = 1; i < points.length; i++) {
    const d = metres(points[i - 1], points[i])
    along += d
    sinceLast += d
    if (sinceLast >= SAMPLE_M || i === points.length - 1) {
      out.push({ p: points[i], at: along, i })
      sinceLast = 0
    }
  }
  return out
}

function buildGraph(routes) {
  const lines = []  // one per route direction
  const nodes = []  // { line, seq, p, at, i }
  const grid = new Map()
  const cellKey = (lat, lng) => `${Math.floor(lat / CELL_DEG)}:${Math.floor(lng / CELL_DEG)}`

  for (const route of routes) {
    const lengthKm = (route.points?.length > 1 ? sample(route.points).at(-1).at : 0) / 1000
    const intercity = lengthKm > INTERCITY_ROUTE_KM
    const speed = route.speedKmh || (intercity ? INTERCITY_KMH : TOWN_KMH)
    const wait = route.frequency ? route.frequency / 2
      : route.defaultWaitMin || (intercity ? DEFAULT_WAIT_INTERCITY_MIN : DEFAULT_WAIT_TOWN_MIN)
    const stops = (route.stops || []).map(s => [s.lat, s.lng])
    const canStopAt = p => !route.stopsOnly || stops.some(s => metres(s, p) <= AT_STOP_M)
    const directions = [
      { points: route.points, towards: route.destination },
      { points: route.returnPoints, towards: route.origin },
    ]
    for (const dir of directions) {
      if (!dir.points || dir.points.length < 2) continue
      const line = { route, points: dir.points, towards: dir.towards, speed, wait, nodes: [] }
      for (const s of sample(dir.points)) {
        const node = { id: nodes.length, line, seq: line.nodes.length, p: s.p, at: s.at, i: s.i, canStop: canStopAt(s.p) }
        nodes.push(node)
        line.nodes.push(node)
        const key = cellKey(s.p[0], s.p[1])
        if (!grid.has(key)) grid.set(key, [])
        grid.get(key).push(node)
      }
      lines.push(line)
    }
  }

  // nodes where you can get on or off within `radius` metres of p,
  // nearest first, at most one per route direction
  function near(p, radius, filter = null) {
    const span = Math.ceil(radius / (CELL_DEG * 111320 * Math.cos(p[0] * Math.PI / 180))) + 1
    const ci = Math.floor(p[0] / CELL_DEG)
    const cj = Math.floor(p[1] / CELL_DEG)
    const best = new Map() // line -> { node, d }
    for (let a = ci - span; a <= ci + span; a++) {
      for (let b = cj - span; b <= cj + span; b++) {
        for (const node of grid.get(`${a}:${b}`) || []) {
          if (!node.canStop || (filter && !filter(node))) continue
          const d = metres(p, node.p)
          if (d > radius) continue
          const cur = best.get(node.line)
          if (!cur || d < cur.d) best.set(node.line, { node, d })
        }
      }
    }
    return [...best.values()].sort((x, y) => x.d - y.d)
  }

  return { nodes, lines, near }
}

// ---------- search ----------

// Small binary heap keyed on cost
class Heap {
  constructor() { this.a = [] }
  get size() { return this.a.length }
  push(item) {
    const a = this.a
    a.push(item)
    let i = a.length - 1
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (a[parent].cost <= a[i].cost) break;
      [a[parent], a[i]] = [a[i], a[parent]]
      i = parent
    }
  }
  pop() {
    const a = this.a
    const top = a[0]
    const last = a.pop()
    if (a.length) {
      a[0] = last
      let i = 0
      for (;;) {
        const l = 2 * i + 1, r = l + 1
        let m = i
        if (l < a.length && a[l].cost < a[m].cost) m = l
        if (r < a.length && a[r].cost < a[m].cost) m = r
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]]
        i = m
      }
    }
    return top
  }
}

// Quickest trip from `from` to `to` ([lat, lng]), avoiding any route in `banned`
function search(graph, from, to, banned = new Set()) {
  const best = new Float64Array(graph.nodes.length).fill(Infinity)
  const prev = new Array(graph.nodes.length)  // { node | 'start', how: 'ride' | 'board' | 'change' }
  const heap = new Heap()
  const usable = line => !banned.has(line.route._id)
  const isStation = n => n.line.route.stopsOnly

  for (const { node, d } of [...graph.near(from, MAX_WALK_END_M), ...graph.near(from, TAXI_MAX_M, isStation)]) {
    if (!usable(node.line)) continue
    const taxi = d > MAX_WALK_END_M
    const cost = (taxi ? taxiMin(d) + TAXI_PENALTY_MIN : walkMin(d)) + node.line.wait
    if (cost < best[node.id]) {
      best[node.id] = cost
      prev[node.id] = { from: 'start', how: 'board', walkM: d, taxi }
      heap.push({ id: node.id, cost })
    }
  }

  // where we could get off and walk (or take a taxi from a station) to the destination
  const finishers = new Map(graph.near(to, TAXI_MAX_M, isStation).map(({ node, d }) => [node.line, { node, d }]))
  for (const f of graph.near(to, MAX_WALK_END_M)) finishers.set(f.node.line, f)
  let bestEnd = { cost: Infinity }
  // walking the whole way is always an option for short trips
  const direct = metres(from, to)
  if (direct <= MAX_WALK_END_M * 1.5) bestEnd = { cost: walkMin(direct), walkOnly: true, walkM: direct }

  while (heap.size) {
    const { id, cost } = heap.pop()
    if (cost > best[id] || cost >= bestEnd.cost) continue
    const node = graph.nodes[id]
    const line = node.line

    // get off here and walk to the destination? (only from this line's nearest point to it)
    const fin = finishers.get(line)
    if (fin && fin.node.seq === node.seq) {
      const taxi = fin.d > MAX_WALK_END_M
      const total = cost + (taxi ? taxiMin(fin.d) + TAXI_PENALTY_MIN : walkMin(fin.d))
      if (total < bestEnd.cost) bestEnd = { cost: total, node, walkM: fin.d, taxi }
    }

    // stay on: ride to the next point along this direction
    const next = line.nodes[node.seq + 1]
    if (next) {
      const c = cost + (next.at - node.at) / (line.speed * 1000) * 60
      if (c < best[next.id]) {
        best[next.id] = c
        prev[next.id] = { from: node, how: 'ride' }
        heap.push({ id: next.id, cost: c })
      }
    }

    // change: get off here and walk to a different colectivo nearby
    // (bus and train stations are often a walk from the colectivo stands)
    const changes = !node.canStop ? []
      : line.route.stopsOnly ? graph.near(node.p, MAX_WALK_STATION_M)
      : [...graph.near(node.p, MAX_WALK_CHANGE_M), ...graph.near(node.p, MAX_WALK_STATION_M, isStation)]
    for (const { node: other, d } of changes) {
      if (other.line === line || other.line.route === line.route || !usable(other.line)) continue
      const c = cost + walkMin(d) + other.line.wait + CHANGE_PENALTY_MIN
      if (c < best[other.id]) {
        best[other.id] = c
        prev[other.id] = { from: node, how: 'change', walkM: d }
        heap.push({ id: other.id, cost: c })
      }
    }
  }
  return bestEnd.cost === Infinity ? null : { ...bestEnd, prev }
}

// ---------- turning a search result into legs ----------

function nearestStopName(route, p) {
  let best = null
  const within = route.stopsOnly ? AT_STOP_M : 150
  for (const s of [...(route.stops || []), ...(route.returnStops || [])]) {
    const d = metres(p, [s.lat, s.lng])
    if (d < within && (!best || d < best.d)) best = { d, name: s.name }
  }
  return best?.name || null
}

function endLeg(from, to, m, taxi) {
  return taxi
    ? { type: 'taxi', from, to, metres: Math.round(m), minutes: Math.round(taxiMin(m)) }
    : { type: 'walk', from, to, metres: Math.round(m), minutes: Math.round(walkMin(m)) }
}

function toItinerary(result, from, to) {
  if (result.walkOnly) {
    return {
      minutes: Math.round(result.cost), changes: 0,
      legs: [{ type: 'walk', from, to, metres: Math.round(result.walkM), minutes: Math.round(walkMin(result.walkM)) }],
    }
  }
  // walk back from the last node to the start, collecting rides
  const rides = []
  let node = result.node
  let ride = { line: node.line, endNode: node }
  for (;;) {
    const step = result.prev[node.id]
    if (step.how === 'ride') { node = step.from; continue }
    ride.startNode = node
    ride.walkBeforeM = step.walkM
    ride.taxiBefore = step.taxi
    rides.unshift(ride)
    if (step.from === 'start') break
    node = step.from
    ride = { line: node.line, endNode: node }
  }

  const penalty = (rides[0].taxiBefore ? TAXI_PENALTY_MIN : 0) + (result.taxi ? TAXI_PENALTY_MIN : 0)
  const legs = []
  let here = from
  for (const r of rides) {
    const board = r.startNode.p
    legs.push(endLeg(here, board, r.walkBeforeM, r.taxiBefore))
    const route = r.line.route
    const rideM = r.endNode.at - r.startNode.at
    legs.push({
      type: 'ride',
      routeId: route._id,
      routeName: route.name,
      colour: route.colour,
      mode: route.mode || 'colectivo',
      stopsOnly: !!route.stopsOnly,
      towards: r.line.towards,
      board, alight: r.endNode.p,
      boardStop: nearestStopName(route, board),
      alightStop: nearestStopName(route, r.endNode.p),
      waitMinutes: Math.round(r.line.wait),
      minutes: Math.round(rideM / (r.line.speed * 1000) * 60),
      metres: Math.round(rideM),
      points: r.line.points.slice(r.startNode.i, r.endNode.i + 1),
    })
    here = r.endNode.p
  }
  legs.push(endLeg(here, to, result.walkM, result.taxi))
  return {
    minutes: Math.round(result.cost - penalty),
    changes: rides.length - 1,
    legs: legs.filter(l => l.type !== 'walk' || l.metres > 20),
  }
}

// Up to `count` different trips: after each, ban its routes and look again
function plan(graph, from, to, count = 3) {
  const trips = []
  const banned = new Set()
  for (let n = 0; n < count * 2 && trips.length < count; n++) {
    const result = search(graph, from, to, banned)
    if (!result) break
    const trip = toItinerary(result, from, to)
    const rides = trip.legs.filter(l => l.type === 'ride')
    const key = rides.map(l => l.routeId).join('>')
    const riddenM = rides.reduce((sum, l) => sum + l.metres, 0)
    const overshoots = rides.some(l =>
      Math.min(...l.points.map(q => metres(q, to))) < metres(l.alight, to) - OVERSHOOT_M)
    const sensible = !overshoots && riddenM <= MAX_DETOUR * metres(from, to) + 5000
    if (sensible && !trips.some(t => t.key === key)) trips.push({ ...trip, key })
    if (!rides.length) break
    rides.forEach(l => banned.add(l.routeId))
  }
  trips.sort((a, b) => a.minutes - b.minutes)
  const best = trips[0]?.minutes ?? 0
  return trips
    .filter((t, i) => i === 0 || (t.minutes <= best * MAX_ALT_FACTOR && t.changes <= MAX_CHANGES))
    .map(({ key, ...t }) => t)
}

module.exports = function registerPlanner(app, { repo }) {
  let cache = null

  async function graph() {
    if (!cache || Date.now() - cache.at > CACHE_MS) {
      cache = { at: Date.now(), graph: buildGraph(await repo.getAllRoutes()) }
    }
    return cache.graph
  }

  // GET /plan?from=lat,lng&to=lat,lng
  app.get('/plan', async (req, res) => {
    const parse = s => {
      const [lat, lng] = String(s || '').split(',').map(Number)
      return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lat, lng] : null
    }
    const from = parse(req.query.from)
    const to = parse(req.query.to)
    if (!from || !to) return res.status(400).send('from and to should be lat,lng')
    const g = await graph()
    const reachable = p => g.near(p, MAX_WALK_END_M).length || g.near(p, TAXI_MAX_M, n => n.line.route.stopsOnly).length
    if (!reachable(from) && metres(from, to) > MAX_WALK_END_M * 1.5) {
      return res.send({ trips: [], reason: 'no_route_near_start' })
    }
    if (!reachable(to) && metres(from, to) > MAX_WALK_END_M * 1.5) {
      return res.send({ trips: [], reason: 'no_route_near_end' })
    }
    const trips = plan(g, from, to)
    res.send({ trips, reason: trips.length ? null : 'no_connection' })
  })

  return { invalidate: () => { cache = null } }
}
