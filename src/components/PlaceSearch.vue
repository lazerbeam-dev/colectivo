<template>
  <div class="placeSearch">
    <input ref="input" :id="inputId" :class="inputClass" :value="modelValue" :placeholder="placeholder"
      autocomplete="off" spellcheck="false"
      @input="onInput($event.target.value)" @focus="onFocus($event)" @blur="open = false"
      @keydown.down.prevent="move(1)" @keydown.up.prevent="move(-1)"
      @keydown.enter.prevent="submit()" @keydown.esc="open = false">
    <ul v-if="open && (items.length || note)" class="suggestions">
      <li v-for="(item, i) in items" :key="item.key" :class="{ active: i === active }"
        @mousedown.prevent="choose(item)" @mouseenter="active = i">
        <span class="suggestIcon">{{ item.icon }}</span>
        <span class="suggestText">
          <span class="suggestName">{{ item.name }}</span>
          <span v-if="item.detail" class="suggestDetail">{{ item.detail }}</span>
        </span>
      </li>
      <li v-if="note" class="suggestNote">{{ note }}</li>
    </ul>
  </div>
</template>

<script>
import axios from 'axios'
import { Geolocation } from '@capacitor/geolocation'
import { routeLabel } from '@/map/routeMap'

// A search box with suggestions as you type: "my location", our own routes and
// stops (instant), then places from OpenStreetMap (via the server's /suggest).
// Emits `select` with one of:
//   { type: 'location', latlng }   { type: 'route', route }
//   { type: 'stop', latlng, name, route }   { type: 'place', latlng, name }
//   { type: 'text', text }   (Enter with nothing to suggest)
const fold = s => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export default {
  name: 'PlaceSearch',
  props: {
    modelValue: { type: String, default: '' },
    placeholder: String,
    inputId: String,
    inputClass: [String, Array, Object],
    routes: { type: Array, default: () => [] },
    withRoutes: { type: Boolean, default: false }, // offer whole routes, not just their stops
    withLocation: { type: Boolean, default: true },
    near: { type: Function, default: null }, // () => [lat, lng] to bias place results
  },
  emits: ['update:modelValue', 'select'],
  data() {
    return { open: false, active: -1, places: [], note: null, locating: false }
  },
  computed: {
    items() {
      const q = fold(this.modelValue.trim())
      const out = []
      if (this.withLocation && q.length < 2) {
        out.push({ key: 'here', type: 'location', icon: '◎', name: this.$t('my_location') })
      }
      if (q.length < 2) return out
      if (this.withRoutes) {
        this.routes
          .filter(r => [r.name, r.origin, r.destination, r.ref].some(f => fold(f).includes(q)))
          .slice(0, 3)
          .forEach(r => out.push({ key: `r${r._id}`, type: 'route', icon: '〰', name: routeLabel(r), detail: this.$t('suggest_route'), route: r }))
      }
      const stops = new Set()
      for (const r of this.routes) {
        for (const s of r.stops || []) {
          if (stops.size >= 3) break
          if (!fold(s.name).includes(q) || stops.has(s.name)) continue
          stops.add(s.name)
          out.push({ key: `s${r._id}${s.name}`, type: 'stop', icon: '●', name: s.name, detail: routeLabel(r), latlng: [s.lat, s.lng], route: r })
        }
      }
      for (const p of this.places) {
        out.push({ key: `p${p.lat},${p.lng}${p.name}`, type: 'place', icon: '○', name: p.name, detail: p.detail, latlng: [p.lat, p.lng] })
      }
      return out
    },
  },
  methods: {
    onFocus(event) {
      event.target.select()
      this.open = true
      this.active = -1
    },
    onInput(text) {
      this.$emit('update:modelValue', text)
      this.open = true
      this.active = -1
      this.note = null
      clearTimeout(this.timer)
      const q = text.trim()
      if (q.length < 2) { this.places = []; return }
      this.timer = setTimeout(() => this.fetchPlaces(q), 250)
    },
    async fetchPlaces(q) {
      const near = this.near?.()
      const params = { q, ...(near ? { lat: near[0], lng: near[1] } : {}) }
      try {
        const res = await axios.get(this.$store.state.serverUrl + '/suggest', { params })
        // ignore answers to something the rider has since typed over
        if (this.modelValue.trim() === q) this.places = res.data
      } catch (e) {
        this.places = []
      }
    },
    move(step) {
      if (!this.open) { this.open = true; return }
      const n = this.items.length
      if (n) this.active = (this.active + step + n) % n
    },
    submit() {
      const item = this.items[this.active] ?? this.items.find(i => i.type !== 'location')
      if (item) this.choose(item)
      else if (this.modelValue.trim()) {
        this.open = false
        this.$emit('select', { type: 'text', text: this.modelValue.trim() })
      }
    },
    async choose(item) {
      if (item.type === 'location') return this.locate()
      this.open = false
      this.places = []
      this.$emit('update:modelValue', item.name)
      this.$emit('select', item)
      this.$refs.input.blur()
    },
    async locate() {
      this.note = this.$t('finding_location')
      try {
        const pos = await Geolocation.getCurrentPosition({ timeout: 8000, maximumAge: 60 * 1000 })
        this.note = null
        this.open = false
        this.$emit('update:modelValue', this.$t('my_location'))
        this.$emit('select', { type: 'location', latlng: [pos.coords.latitude, pos.coords.longitude] })
        this.$refs.input.blur()
      } catch (e) {
        this.note = this.$t('no_location')
      }
    },
    focus() {
      this.$refs.input.focus()
    },
  },
}
</script>

<style>
.placeSearch {
  position: relative;
}
.placeSearch .suggestions {
  position: absolute;
  z-index: 2000;
  top: calc(100% - 6px);
  left: 0;
  right: 0;
  margin-top: 0;
  min-width: 260px;
  margin: 0;
  padding: 4px 0;
  list-style: none;
  background: #fff;
  border-radius: 10px;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.18);
  text-align: left;
  max-height: 60vh;
  overflow-y: auto;
}
.placeSearch .suggestions li {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 7px 12px;
  cursor: pointer;
}
.placeSearch .suggestions li.active {
  background: #eef6f6;
}
.placeSearch .suggestIcon {
  flex: none;
  width: 16px;
  color: #158c8c;
  text-align: center;
  font-size: 14px;
  line-height: 20px;
}
.placeSearch .suggestText {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.placeSearch .suggestName {
  font-size: 14px;
  line-height: 20px;
  color: #333;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.placeSearch .suggestDetail {
  font-size: 12px;
  line-height: 16px;
  color: #888;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.placeSearch .suggestions li.suggestNote {
  cursor: default;
  font-size: 13px;
  color: #777;
}
</style>
