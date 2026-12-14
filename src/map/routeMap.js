// All the Leaflet code lives here so the Vue views only deal with route data.
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import modesData from '@/modes.json'

// How a route looks in each state. `w` is its normal line weight
// (coaches and trains are drawn a little heavier - see src/modes.json).
const STYLE = {
  base: w => ({ weight: w, opacity: 0.75 }),
  hover: w => ({ weight: w + 2, opacity: 0.9 }),
  // the other routes while one is selected: quieter, but still easy to see and tap
  faded: w => ({ weight: Math.max(2, w - 1), opacity: 0.4 }),
  fadedHover: w => ({ weight: w + 1, opacity: 0.85 }),
  selected: w => ({ weight: w + 4, opacity: 1 }),
  background: w => ({ weight: w, opacity: 0.35 }), // saved routes while drawing a new one
}
const modeOf = route => modesData.modes[route.mode] || modesData.modes.colectivo
const TAP_PX = 12 // how close (in screen pixels) a tap must be to count as on a route

export function routeLabel(route) {
  if (route.name) return route.name
  if (route.origin && route.destination) return `${route.origin} ⇄ ${route.destination}`
  return 'Unnamed route'
}

export default class RouteMap {
  // handlers: { onSelect(route), onChoose([routes]), onClear(), onMapClick(latlng) }
  constructor(el, handlers = {}) {
    this.handlers = handlers
    this.entries = [] // { route, lines: [], hits: [], stops: LayerGroup }
    this.selected = null
    this.editing = false
    this.filter = null // route => bool; null shows everything

    this.map = L.map(el, { zoomControl: false }).setView([20.64, -87.08], 13)
    L.control.zoom({ position: 'bottomright' }).addTo(this.map)
    // OSM's own tiles are fine for development; production needs a tile
    // provider (OSM's usage policy forbids heavy app traffic).
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      className: 'quietTiles',
      // One credit for both the map and the route data (ODbL), always visible
      attribution: 'Map &amp; route data © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(this.map)

    this.routeLayer = L.layerGroup().addTo(this.map)
    this.draftLayer = L.layerGroup().addTo(this.map)

    this.tripLayer = L.layerGroup().addTo(this.map)
    // screen space covered by the toolbar (top) and bottom sheets, so fitted
    // views land in the part of the map you can actually see
    this.insets = () => ({ top: 90, bottom: 280 })
    this.picking = null // one-shot callback while choosing a point for directions

    this.map.on('click', (e) => {
      const ll = [e.latlng.lat, e.latlng.lng]
      if (this.picking) {
        const cb = this.picking
        this.pick(null)
        cb(ll)
      } else if (this.editing) this.handlers.onMapClick?.(ll)
      else this.clearSelection()
    })
  }

  destroy() {
    this.map.remove()
  }

  // ---------- viewing routes ----------

  setRoutes(routes) {
    this.routeLayer.clearLayers()
    this.entries = []
    this.selected = null
    for (const route of routes) {
      const mode = modeOf(route)
      const entry = { route, lines: [], decor: [], hits: [], stops: L.layerGroup(), visible: true, weight: mode.weight || 3 }
      for (const pts of [route.points, route.returnPoints]) {
        if (!pts || pts.length < 2) continue
        const colour = mode.colour || route.colour || '#555'
        const line = L.polyline(pts, { color: colour, ...STYLE.base(entry.weight), interactive: false }).addTo(this.routeLayer)
        if (mode.rail) {
          // railway look: white dashes along a dark line
          entry.decor.push(L.polyline(pts, { color: '#fff', weight: 2, dashArray: '6 10', interactive: false }).addTo(this.routeLayer))
        }
        // wide invisible line on top makes routes easy to tap on a phone
        const hit = L.polyline(pts, { color: '#000', weight: 20, opacity: 0 }).addTo(this.routeLayer)
        hit.on('click', (e) => { L.DomEvent.stop(e); this.tap(e.latlng) })
        hit.on('mouseover', () => {
          if (!this.selected) this.paint(entry, 'hover')
          else if (this.selected !== entry) this.paint(entry, 'fadedHover')
        })
        hit.on('mouseout', () => {
          if (!this.selected) this.paint(entry, 'base')
          else if (this.selected !== entry) this.paint(entry, 'faded')
        })
        hit.bindTooltip(routeLabel(route), { sticky: true })
        entry.lines.push(line)
        entry.hits.push(hit)
      }
      for (const s of [...(route.stops || []), ...(route.returnStops || [])]) {
        L.circleMarker([s.lat, s.lng], {
          radius: 5, color: route.colour || '#555', weight: 2, fillColor: '#fff', fillOpacity: 1,
        }).bindTooltip(s.name || 'Stop').addTo(entry.stops)
      }
      this.entries.push(entry)
    }
    this.applyFilter()
  }

  // Style a route's line (and railway dashes) for a state: base, hover, faded, selected, background
  paint(entry, state) {
    const style = STYLE[state](entry.weight)
    entry.lines.forEach(l => l.setStyle(style))
    entry.decor.forEach(d => d.setStyle({ weight: Math.max(1.5, style.weight - 3.5), opacity: Math.min(1, style.opacity + 0.15) }))
  }

  // Show only routes for which fn(route) is true (null = all of them)
  setFilter(fn) {
    this.filter = fn
    this.applyFilter()
  }

  applyFilter() {
    for (const e of this.entries) {
      e.visible = !this.filter || this.filter(e.route)
      for (const layer of [...e.lines, ...e.decor, ...(this.editing ? [] : e.hits)]) {
        if (e.visible) layer.addTo(this.routeLayer)
        else this.routeLayer.removeLayer(layer)
      }
    }
    if (this.selected && !this.selected.visible) this.clearSelection()
  }

  fitVisible() {
    const lines = this.entries.filter(e => e.visible).flatMap(e => e.lines)
    if (lines.length) this.map.fitBounds(L.featureGroup(lines).getBounds(), { padding: [30, 30] })
  }

  // ---------- directions ----------

  // The next tap on the map calls cb([lat, lng]) instead of its usual action
  pick(cb) {
    this.picking = cb
    this.map.getContainer().classList.toggle('pickingPoint', !!cb)
  }

  // Draw a planned trip: walking dashed, each ride in its route's colour,
  // everything else faded so the trip stands out.
  showTrip(trip, from, to) {
    this.tripLayer.clearLayers()
    this.clearSelection()
    for (const e of this.entries) this.paint(e, 'faded')
    const all = [from, to]
    for (const leg of trip?.legs || []) {
      if (leg.type === 'walk') {
        L.polyline([leg.from, leg.to], { color: '#555', weight: 3, dashArray: '2 7', opacity: 0.9, interactive: false })
          .addTo(this.tripLayer)
      } else if (leg.type === 'taxi') {
        // we don't know the taxi's streets, so just a straight hint
        L.polyline([leg.from, leg.to], { color: '#e0a800', weight: 4, dashArray: '8 6', opacity: 0.9, interactive: false })
          .addTo(this.tripLayer)
        all.push(leg.from, leg.to)
      } else {
        L.polyline(leg.points, { color: '#fff', weight: 10, opacity: 0.9, interactive: false }).addTo(this.tripLayer)
        L.polyline(leg.points, { color: leg.colour || '#3366ff', weight: 6, opacity: 1, interactive: false }).addTo(this.tripLayer)
        for (const p of [leg.board, leg.alight]) {
          L.circleMarker(p, { radius: 6, color: leg.colour || '#3366ff', weight: 3, fillColor: '#fff', fillOpacity: 1, interactive: false })
            .addTo(this.tripLayer)
        }
        all.push(...leg.points)
      }
    }
    this.showEnds(from, to)
    if (all.filter(Boolean).length > 1) this.focus(all.filter(Boolean))
  }

  // The A / B markers for a planned trip (also shown before there's a result)
  showEnds(from, to) {
    for (const m of [this.fromMarker, this.toMarker]) if (m) this.map.removeLayer(m)
    const mk = (p, kind, label) => p && L.marker(p, {
      icon: L.divIcon({ className: `draftMarker draftMarker-${kind}`, html: label, iconSize: [22, 22] }),
      interactive: false,
    }).addTo(this.map)
    this.fromMarker = mk(from, 'start', 'A')
    this.toMarker = mk(to, 'end', 'B')
  }

  clearTrip() {
    this.tripLayer.clearLayers()
    this.showEnds(null, null)
    this.pick(null)
    for (const e of this.entries) this.paint(e, 'base')
  }

  focus(points) {
    const { top, bottom } = this.insets()
    if (points?.length) this.map.fitBounds(L.latLngBounds(points), { paddingTopLeft: [30, top], paddingBottomRight: [30, bottom], maxZoom: 17 })
  }

  // The blue "you are here" dot
  showLocation(latlng) {
    if (!this.hereMarker) {
      this.hereMarker = L.circleMarker(latlng, {
        radius: 7, color: '#fff', weight: 3, fillColor: '#2a7de1', fillOpacity: 1, interactive: false,
      }).addTo(this.map)
    } else this.hereMarker.setLatLng(latlng)
  }

  // Metres from latlng to the nearest point on any route (rough, for "is the user near our routes?")
  distanceToRoutes(latlng) {
    const here = L.latLng(latlng)
    let best = Infinity
    for (const e of this.entries) {
      for (const line of e.lines) {
        for (const ll of line.getLatLngs()) best = Math.min(best, here.distanceTo(ll))
      }
    }
    return best
  }

  fitRoutes(filter = () => true) {
    const lines = this.entries.filter(e => filter(e.route)).flatMap(e => e.lines)
    if (lines.length) this.map.fitBounds(L.featureGroup(lines).getBounds(), { padding: [20, 20], animate: false })
  }

  // A tap may land where several routes share a street: offer a choice.
  tap(latlng) {
    if (this.planning) return // route taps are off while using directions
    const p = this.map.latLngToLayerPoint(latlng)
    let near = this.entries.filter(e => e.visible && e.lines.some(line => {
      const pts = line.getLatLngs().map(ll => this.map.latLngToLayerPoint(ll))
      for (let i = 0; i < pts.length - 1; i++) {
        if (L.LineUtil.pointToSegmentDistance(p, pts[i], pts[i + 1]) <= TAP_PX) return true
      }
      return false
    }))
    // with a route open, a tap where it overlaps others means "show me the other one"
    if (this.selected && near.length > 1) near = near.filter(e => e !== this.selected)
    // switching between routes on screen shouldn't throw the map somewhere else
    // (so two routes can be compared); only re-fit if the new one runs off screen
    const fit = r => !this.map.getBounds().contains(L.featureGroup(this.entries.find(e => e.route === r).lines).getBounds())
    if (near.length === 1) this.select(near[0].route, { fit: fit(near[0].route) })
    else if (near.length > 1) this.handlers.onChoose?.(near.map(e => e.route))
  }

  select(route, { fit = true } = {}) {
    const entry = this.entries.find(e => e.route === route || e.route._id === route._id)
    if (!entry) return
    this.selected = entry
    for (const e of this.entries) {
      const on = e === entry
      this.paint(e, on ? 'selected' : 'faded')
      if (on) {
        e.lines.forEach(l => l.bringToFront())
        e.decor.forEach(d => d.bringToFront())
        // stops must sit above the line - and addTo() is a no-op if they're
        // already showing (e.g. the route was tapped twice), so raise them too
        e.stops.addTo(this.map)
        e.stops.eachLayer(s => s.bringToFront())
      } else this.map.removeLayer(e.stops)
    }
    if (fit) {
      // leave room at the bottom for the info panel
      const { top, bottom } = this.insets()
      this.map.fitBounds(L.featureGroup(entry.lines).getBounds(), {
        paddingTopLeft: [20, top], paddingBottomRight: [20, bottom], maxZoom: 16,
      })
    }
    this.handlers.onSelect?.(entry.route)
  }

  clearSelection() {
    if (!this.selected) return
    this.selected = null
    for (const e of this.entries) {
      this.paint(e, 'base')
      this.map.removeLayer(e.stops)
    }
    this.handlers.onClear?.()
  }

  goTo(latlng, zoom = 15) {
    this.map.setView(latlng, zoom)
  }

  // ---------- editing a route ----------

  setEditing(on) {
    this.editing = on
    this.map.getContainer().classList.toggle('pickingPoint', on)
    if (on) this.clearSelection()
    else this.draftLayer.clearLayers()
    // fade saved routes while drawing so the draft stands out
    for (const e of this.entries) this.paint(e, on ? 'background' : 'base')
    for (const e of this.entries) e.hits.forEach(h => on || !e.visible ? this.routeLayer.removeLayer(h) : h.addTo(this.routeLayer))
  }

  // kind: 'start' | 'end' | 'waypoint'. Returns the marker; onMove([lat, lng]) after a drag.
  addMarker(latlng, kind, onMove, label) {
    const icon = L.divIcon({
      className: `draftMarker draftMarker-${kind}`,
      html: label ?? '',
      iconSize: kind === 'waypoint' ? [16, 16] : [22, 22],
    })
    const marker = L.marker(latlng, { icon, draggable: true, autoPan: true }).addTo(this.draftLayer)
    marker.on('dragend', () => { const ll = marker.getLatLng(); onMove([ll.lat, ll.lng]) })
    return marker
  }

  removeLayer(layer) {
    this.draftLayer.removeLayer(layer)
  }

  // The routed line being drawn. Tapping it adds a waypoint there.
  drawDraft(points, colour, onLineClick) {
    if (this.draftLine) this.draftLayer.removeLayer(this.draftLine)
    if (this.draftHit) this.draftLayer.removeLayer(this.draftHit)
    this.draftLine = L.polyline(points, { color: colour || '#3366ff', weight: 6, opacity: 0.85, interactive: false })
      .addTo(this.draftLayer)
    this.draftHit = L.polyline(points, { color: '#000', weight: 20, opacity: 0 }).addTo(this.draftLayer)
    this.draftHit.on('click', (e) => { L.DomEvent.stop(e); onLineClick?.([e.latlng.lat, e.latlng.lng]) })
    this.draftHit.bindTooltip('Tap to add a point here, then drag it onto the right street', { sticky: true })
    this.draftLine.bringToBack()
  }

  // A previously saved leg shown for reference while editing the other one
  drawReference(points, colour) {
    if (points?.length > 1) {
      L.polyline(points, { color: colour || '#888', weight: 4, opacity: 0.5, dashArray: '6 8', interactive: false })
        .addTo(this.draftLayer)
    }
  }

  fitPoints(points) {
    if (points.length > 1) this.map.fitBounds(L.latLngBounds(points), { padding: [60, 60] })
  }
}
