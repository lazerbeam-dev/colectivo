<template>
  <div class="planView">
    <div v-for="end in ['from', 'to']" :key="end" class="planRow">
      <span class="planDot" :class="end">{{ end === 'from' ? 'A' : 'B' }}</span>
      <PlaceSearch class="planSearch" input-class="planInput" v-model="text[end]" :routes="routes" :near="near"
        :placeholder="$t(end === 'from' ? 'plan_from' : 'plan_to')" @select="item => chosen(end, item)" />
      <button v-if="end === 'from'" class="planIconButton" :title="$t('my_location')" @click="useMyLocation()">◎</button>
      <button class="planIconButton" :class="{ active: picking === end }" :title="$t('pick_on_map')" @click="pickOnMap(end)">⌖</button>
    </div>
    <p v-if="message" class="planMessage">{{ message }}</p>
  </div>
</template>

<script>
import axios from 'axios'
import { Geolocation } from '@capacitor/geolocation'
import PlaceSearch from '@/components/PlaceSearch.vue'

// From / To for the journey planner. Each end can come from typing a place,
// "my location", or tapping the map. Emits `ends` whenever either changes.
export default {
  name: 'PlanView',
  components: { PlaceSearch },
  props: {
    routes: { type: Array, default: () => [] },
    near: { type: Function, default: null },
  },
  emits: ['ends', 'pick'],
  data() {
    return {
      text: { from: '', to: '' },
      points: { from: null, to: null },
      picking: null,
      message: null,
    }
  },
  methods: {
    set(end, latlng, label) {
      this.points[end] = latlng
      this.text[end] = label
      this.picking = null
      this.message = null
      this.$emit('ends', { ...this.points })
    },
    chosen(end, item) {
      if (item.type === 'text') return this.lookUp(end, item.text)
      const label = item.type === 'location' ? this.$t('my_location') : item.name
      this.set(end, item.latlng, label)
    },
    async lookUp(end, text) {
      const query = text.trim()
      if (!query) return
      try {
        const res = await axios.post(this.$store.state.serverUrl + '/search', { query })
        if (res.data) this.set(end, [res.data.lat, res.data.lng], res.data.name.split(',').slice(0, 2).join(','))
        else this.message = this.$t('place_not_found', { query })
      } catch (e) {
        this.message = this.$t('error')
      }
    },
    async useMyLocation() {
      try {
        const pos = await Geolocation.getCurrentPosition({ timeout: 8000, maximumAge: 60 * 1000 })
        this.set('from', [pos.coords.latitude, pos.coords.longitude], this.$t('my_location'))
      } catch (e) {
        this.message = this.$t('no_location')
      }
    },
    pickOnMap(end) {
      this.picking = this.picking === end ? null : end
      this.message = this.picking ? this.$t('tap_the_map') : null
      this.$emit('pick', this.picking)
    },
    picked(latlng) {
      if (this.picking) this.set(this.picking, latlng, this.$t('point_on_map'))
    },
    reset() {
      this.text = { from: '', to: '' }
      this.points = { from: null, to: null }
      this.picking = null
      this.message = null
    },
  },
}
</script>

<style>
.planView {
  padding: 8px 0 2px;
}
.planRow {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 6px;
}
.planDot {
  flex: none;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  color: #fff;
  font: bold 11px/20px sans-serif;
  text-align: center;
}
.planDot.from { background: #2e9e5b; }
.planDot.to { background: #d64545; }
.planSearch {
  flex: 1;
  min-width: 0;
}
.planInput {
  width: 100%;
  box-sizing: border-box;
  font: inherit;
  font-size: 14px;
  padding: 7px 9px;
  border: 1px solid #ddd;
  border-radius: 8px;
  background: #f6f6f6;
}
.planIconButton {
  flex: none;
  width: 34px;
  height: 34px;
  border: 1px solid #ddd;
  border-radius: 8px;
  background: #fff;
  font-size: 17px;
  line-height: 1;
  color: #555;
  cursor: pointer;
}
.planIconButton.active {
  background: #158c8c;
  border-color: #158c8c;
  color: #fff;
}
.planView .planMessage {
  font-size: 12px;
  line-height: 1.4;
  color: #666;
  margin: 0;
}
</style>
