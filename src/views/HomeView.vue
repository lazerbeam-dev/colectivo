<template>
  <div id="container">
    <div id="floating-panel" class="center navbar">
      <div id="allDashboardContent">
        <div id="logoImage">
          <img src="../assets/wordmark.png" class="noPointers" id="logo">
        </div>

        <div id="minimizableContent">
          <div id="dashboardContent">
            <div id="searchFunction">
              <PlaceSearch ref="search" v-model="searchText" input-id="goToLocationInput" input-class="center"
                :placeholder="$t('search_routes')" :routes="addRoute ? [] : routes" :with-routes="true"
                :near="mapCentre" @select="item => searchSelect(item)" />
              <button id="goToLocationButton" :title="$t('search_routes')" class="functionalButton center marginRight"
              @click="$refs.search.submit()">
                <img class="buttonImage" src="../assets/magnifying-glass.svg">
              </button>
            </div>

            <div id="dashboardButtons">

              <div class="menuCluster" @click.stop>
                <button class="functionalButton marginRight" :title="$t('profile')"
                  @click="showProfileDropdown = !showProfileDropdown; showFilterMenu = false">
                  <div id="profileButton">
                    <img id="threeDotsButton" class="buttonImage" src="../assets/dots-three-vertical.svg" alt="">
                    <div v-show="signedInUsername != null">{{ signedInUsername }} </div>
                  </div>
                </button>
                <div v-show="showProfileDropdown" class="toolbarMenu" @click="showProfileDropdown = false">
                  <template v-if="signedInUsername == null">
                    <button class="menuItem" @click="showLogin = true; showRegistration = false">{{ $t('log_in') }}</button>
                    <button class="menuItem" @click="showRegistration = true; showLogin = false">{{ $t('create_account') }}</button>
                  </template>
                  <template v-else>
                    <div class="menuItem pointsItem" v-if="$store.state.me">
                      {{ $t('points', { count: $store.state.me.points }) }}
                    </div>
                    <button class="menuItem" v-if="isAdmin" @click="showReview = true">
                      {{ $t('review_queue') }} ({{ reviewItems.length }})
                    </button>
                    <button class="menuItem" @click="signOutUser()">{{ $t('log_out') }}</button>
                  </template>
                  <button class="menuItem" @click="showInformation = !showInformation">{{ $t('information') }}</button>
                </div>
              </div>

              <button v-if="signedInUsername != null" class="functionalButton marginRight" :title="$t('add_route')" @click="showAddRoute()">
                <img class="buttonImage" src="../assets/plus.svg" alt="Add Route">
              </button>

              <button class="functionalButton marginRight" :class="{ filterOn: showPlanner }" :title="$t('directions')" @click="togglePlanner()">
                <img class="buttonImage" src="../assets/directions.svg" :alt="$t('directions')">
              </button>

              <div class="filterCluster" v-if="availableTags.length || availableModes.length > 1" @click.stop>
                <button class="functionalButton marginRight" :class="{ filterOn: filterCount }" :title="$t('filter_routes')"
                  @click="showFilterMenu = !showFilterMenu; showProfileDropdown = false">
                  <img class="buttonImage" src="../assets/funnel-simple.svg" :alt="$t('filter_routes')">
                  <span v-if="filterCount" class="filterCount">{{ filterCount }}</span>
                </button>
                <div v-show="showFilterMenu" class="toolbarMenu">
                  <template v-if="availableModes.length > 1">
                    <div class="filterHeading">{{ $t('filter_type') }}</div>
                    <label v-for="m in availableModes" :key="m.key" class="filterItem">
                      <input type="checkbox" :checked="activeModes.includes(m.key)" @change="toggleIn(activeModes, m.key)">
                      <span class="modeSwatch" :class="{ rail: m.rail }" :style="{ background: m.colour || rainbowSwatch }"></span>
                      {{ m.icon }} {{ lang.startsWith('es') ? m.es : m.en }}
                    </label>
                  </template>
                  <template v-if="availableTags.length">
                    <div class="filterHeading">{{ $t('tags') }}</div>
                    <label v-for="t in availableTags" :key="t.key" class="filterItem">
                      <input type="checkbox" :checked="activeTags.includes(t.key)" @change="toggleIn(activeTags, t.key)">
                      {{ t.icon }} {{ tagLabel(t.key, lang) }}
                    </label>
                  </template>
                  <button v-if="filterCount" class="clearFilter" @click="clearTags()">{{ $t('show_all') }}</button>
                </div>
              </div>

              <button class="functionalButton marginRight" :title="$t('select_language')">
                <select id="languageSelect" ref="languageSelectElem" @change="languageChange($refs.languageSelectElem)">
                  <option value="es">ES</option>
                  <option value="en">EN</option>
                </select>
              </button>
            </div>

          </div>

        </div>
        <button class="functionalButton minimize" :title="$t('minimize')" v-show="minimized == false" @click="toggleMinimize()">
          <img class="buttonImage" src="../assets/arrow-line-left.svg">
        </button>

        <button class="functionalButton minimize" :title="$t('maximize')" v-show="minimized == true" @click="toggleMinimize()">
          <img class="buttonImage" src="../assets/arrow-line-right.svg">
        </button>

      </div>
      <PlanView v-if="showPlanner" ref="planView" :routes="routes" :near="mapCentre" @ends="ends => planTrip(ends)" @pick="end => pickForPlan(end)"></PlanView>
      <div v-show="addRoute" class="editorScroll">
        <AddRouteView ref="addRoute"
          @initDirections="x => initDirections(x)"
          @removeWaypointAtIndex="i => removeWaypoint(i)"
          @directions="findDirections()"
          @clickmode="x => clickmode = x"
          @stopEditing="stopEditing()">
        </AddRouteView>
      </div>
    </div>

    <div>
      <div v-if="showLogin">
        <Teleport to="body">
          <LoginView @goToRegistration="showLogin = false; showRegistration = true" @close="showLogin = false"
            @signInUser="signInUser()">
          </LoginView>
        </Teleport>
      </div>
      <div v-if="showRegistration">
        <Teleport to="body">
          <RegistrationView @signInUser="signInUser()"
            @goLogin="showRegistration = false; showLogin = true" @close="showRegistration = false">
          </RegistrationView>
        </Teleport>
      </div>
      <div v-if="showInformation">
        <Teleport to="body">
          <InformationView @signInUser="signInUser()" @close="showInformation = false">
          </InformationView>
        </Teleport>
      </div>
    </div>

    <div id="map" ref="mapEl"></div>

    <div v-if="mapMessage" class="mapMessage">{{ mapMessage }}</div>

    <!-- directions: the trips found -->
    <div v-if="showPlanner && (trips || planLoading || planReason)" class="sheet tripSheet">
      <button class="sheetClose" @click="togglePlanner()" aria-label="close">×</button>
      <p v-if="planLoading" class="tripNote">{{ $t('finding_route') }}</p>
      <p v-else-if="planReason" class="tripNote">{{ $t('plan_' + planReason) }}</p>
      <template v-else>
        <button v-for="(t, i) in trips" :key="i" class="tripSummary" :class="{ on: i === tripIndex }" @click="chooseTrip(i)">
          <span class="tripTime">~{{ formatMinutes(t.minutes) }}</span>
          <span class="tripRides">
            <span v-for="(l, j) in t.legs.filter(l => l.type === 'ride')" :key="j" class="tripChip" :style="{ borderColor: l.colour }">
              {{ shortName(l.routeName) }}
            </span>
            <span v-if="!t.legs.some(l => l.type === 'ride')" class="tripChip">🚶 {{ $t('walk') }}</span>
            <span v-if="t.legs.some(l => l.type === 'taxi')" class="tripChip taxiChip">🚕 {{ $t('taxi') }}</span>
          </span>
          <span class="tripChanges" v-if="t.changes > 0">{{ $t('changes', { count: t.changes }) }}</span>
        </button>
        <ol class="tripSteps" v-if="trips[tripIndex]">
          <li v-for="(l, j) in trips[tripIndex].legs" :key="j" @click="focusLeg(l)" :class="l.type">
            <template v-if="l.type === 'walk'">
              🚶 {{ $t('walk_for', { metres: l.metres, minutes: l.minutes }) }}<span v-if="j === trips[tripIndex].legs.length - 1"> {{ $t('to_destination') }}</span>
            </template>
            <template v-else-if="l.type === 'taxi'">
              🚕 {{ $t('taxi_for', { km: (l.metres / 1000).toFixed(1), minutes: l.minutes }) }}<span v-if="j === trips[tripIndex].legs.length - 1"> {{ $t('to_destination') }}</span><span v-else> {{ $t('to_the_station') }}</span>
            </template>
            <template v-else>
              <div class="rideHead"><span class="swatch" :style="{ background: l.colour }"></span> <b>{{ l.routeName }}</b></div>
              <div>{{ $t('towards') }} {{ l.towards }}</div>
              <div class="rideSub">{{ l.boardStop ? $t('board_at', { stop: l.boardStop }) : $t(l.stopsOnly ? 'board_at_station' : 'wave_it_down') }} · {{ l.waitMinutes >= 90 ? $t('few_a_day') : $t('wait_about', { minutes: l.waitMinutes }) }}</div>
              <div class="rideSub">{{ $t('ride_for', { km: (l.metres / 1000).toFixed(1), minutes: l.minutes }) }}{{ l.alightStop ? ', ' + $t('get_off_at', { stop: l.alightStop }) : '' }}</div>
            </template>
          </li>
        </ol>
        <p class="tripNote">{{ $t('times_are_estimates') }}</p>
      </template>
    </div>

    <!-- moderators: everything waiting for a decision -->
    <div v-if="showReview" class="sheet chooser">
      <button class="sheetClose" @click="showReview = false" aria-label="close">×</button>
      <p class="chooserTitle">{{ $t('review_queue') }}</p>
      <p v-if="!reviewItems.length" class="reviewEmpty">{{ $t('nothing_to_review') }}</p>
      <button v-for="item in reviewItems" :key="item.id" class="chooserItem" @click="openReviewItem(item)">
        <span class="swatch" :style="{ background: item.route?.colour }"></span>
        <span><b>{{ item.what }}</b> · {{ item.route ? routeLabel(item.route) : '?' }}</span>
      </button>
    </div>

    <!-- several routes share the street that was tapped -->
    <div v-if="chooser" class="sheet chooser">
      <button class="sheetClose" @click="closeChooser()" aria-label="close">×</button>
      <p class="chooserTitle">{{ $t('which_route') }}</p>
      <button v-for="r in chooser" :key="r._id" class="chooserItem" @click="chooseRoute(r)">
        <span class="swatch" :style="{ background: r.colour }"></span>
        <span>{{ routeLabel(r) }}</span>
      </button>
    </div>
  </div>
  <RouteView @editRoute="editRoute()" @goLogin="showLogin = true" @close="routeMap.clearSelection()" ref="routeViewPanel"></RouteView>
</template>

<script>
import { toRaw } from 'vue'
import store from '@/store'
import i18next from 'i18next'
import axios from 'axios'
import RouteView from './RouteView.vue'
import LoginView from './LoginView.vue'
import RegistrationView from './RegistrationView.vue'
import InformationView from './InformationView.vue'
import AddRouteView from './AddRouteView.vue'
import PlanView from './PlanView.vue'
import PlaceSearch from '@/components/PlaceSearch.vue'
import RouteMap, { routeLabel } from '@/map/routeMap'
import { TAGS, tagLabel } from '@/tags'
import modesData from '@/modes.json'
import { formatFare } from '@/currency'
import { routeThrough, waypointInsertIndex, simplify } from '@/map/osrm'
import { Geolocation } from '@capacitor/geolocation'

export default {
  name: 'Home',
  components: {
    RouteView,
    LoginView,
    RegistrationView,
    InformationView,
    AddRouteView,
    PlanView,
    PlaceSearch
  },
  data() {
    return {
      routes: [],
      activeTags: [],
      activeModes: [],
      showFilterMenu: false,
      showReview: false,
      showPlanner: false,
      trips: null,
      tripIndex: 0,
      planLoading: false,
      planReason: null,
      lang: 'en',
      chooser: null,
      mapMessage: null,
      searchText: '',
      showLogin: false,
      showRegistration: false,
      showProfileDropdown: false,
      showInformation: false,
      signedInUsername: null,
      minimized: false,
      addRoute: false,
      clickmode: 'normal',
      routeEditing: null,
      // floating panel dragging
      active: false,
      currentX: null,
      currentY: null,
      initialX: null,
      initialY: null,
      xOffset: 0,
      yOffset: 0,
    }
  },
  created() {
    // Leaflet objects must stay out of Vue's reactivity, so they live here
    // rather than in data()
    this.routeMap = null
    this.startMarker = null
    this.endMarker = null
    this.waypointMarkers = []
    this.draftColour = null
  },
  mounted() {
    store.dispatch('initialiseStore')
    this.tokenLogin()

    this.dragItem = document.querySelector('#floating-panel')
    const container = document.querySelector('#container')
    container.addEventListener('touchstart', this.dragStart, false)
    container.addEventListener('touchend', this.dragEnd, false)
    container.addEventListener('touchmove', this.drag, false)
    container.addEventListener('mousedown', this.dragStart, false)
    container.addEventListener('mouseup', this.dragEnd, false)
    container.addEventListener('mousemove', this.drag, false)

    this.routeMap = new RouteMap(this.$refs.mapEl, {
      onSelect: route => this.showRoute(route),
      // the list sits where the route panel does, so swap the panel out for it
      onChoose: routes => { this.$refs.routeViewPanel.hide(); this.chooser = routes },
      onClear: () => { this.$refs.routeViewPanel.hide(); this.chooser = null },
      onMapClick: latlng => this.onEditClick(latlng),
    })
    this.routeMap.insets = () => ({
      top: (document.querySelector('#floating-panel')?.getBoundingClientRect().bottom ?? 80) + 15,
      bottom: Math.round(window.innerHeight * 0.45) + 15,
    })
    this.setInitialLanguage()
    this.loadRoutes()
    this.onSessionExpired = () => { this.signedInUsername = null; this.showLogin = true }
    window.addEventListener('session-expired', this.onSessionExpired)
    this.closeFilterMenu = () => { this.showFilterMenu = false; this.showProfileDropdown = false }
    window.addEventListener('click', this.closeFilterMenu)
  },
  beforeUnmount() {
    window.removeEventListener('session-expired', this.onSessionExpired)
    window.removeEventListener('click', this.closeFilterMenu)
    this.routeMap?.destroy()
  },
  computed: {
    isAdmin() {
      return this.$store.state.signedInUser?.role === 'admin'
    },
    // pending suggestions + safety notes waiting for review or re-confirmation
    reviewItems() {
      if (!this.isAdmin) return []
      const byId = id => this.routes.find(r => r._id === id)
      const now = new Date().toISOString()
      const suggestions = this.$store.state.suggestions.map(s => ({
        id: s._id, route: byId(s.routeId), what: `${this.$t(s.field === 'frequency' ? 'every' : s.field === 'hours' ? 'hours' : 'price')}: ${this.formatSuggestion(s)}`,
      }))
      const notes = this.$store.state.advisories
        .filter(a => a.status === 'pending' || a.expiresAt <= now)
        .map(a => ({ id: a._id, route: byId(a.routeId), what: `⚠️ ${a.status === 'pending' ? this.$t('awaiting_review') : this.$t('expired')}` }))
      return [...suggestions, ...notes]
    },
    // only offer tags that some route actually has
    // route types present in the data, in the order modes.json lists them
    availableModes() {
      const present = new Set(this.routes.map(r => r.mode || 'colectivo'))
      return Object.entries(modesData.modes).filter(([k]) => present.has(k)).map(([key, m]) => ({ key, ...m }))
    },
    filterCount() {
      return this.activeTags.length + this.activeModes.length
    },
    rainbowSwatch() {
      return `linear-gradient(90deg, ${modesData.rainbow.join(', ')})`
    },
    availableTags() {
      return TAGS.filter(t => this.routes.some(r => r.tags?.includes(t.key)))
    },
  },
  methods: {
    routeLabel,
    tagLabel,
    // ---------- directions ----------
    togglePlanner() {
      this.showPlanner = !this.showPlanner
      this.trips = null
      this.planReason = null
      this.routeMap.clearTrip()
      this.routeMap.planning = this.showPlanner
      if (this.showPlanner) {
        if (this.addRoute) { this.addRoute = false; this.stopEditing() }
        this.routeMap.clearSelection()
      }
    },
    pickForPlan(end) {
      this.routeMap.pick(end ? latlng => this.$refs.planView.picked(latlng) : null)
    },
    async planTrip({ from, to }) {
      this.routeMap.showEnds(from, to)
      if (!from || !to) {
        // only one end so far: show it, so the other can be picked nearby
        const one = from || to
        if (one) this.routeMap.goTo(one, 14)
        return
      }
      this.planLoading = true
      this.planReason = null
      try {
        const res = await axios.get(`${this.$store.state.serverUrl}/plan`, { params: { from: from.join(','), to: to.join(',') } })
        this.trips = res.data.trips
        this.planReason = res.data.reason
        this.tripIndex = 0
        this.planEnds = { from, to }
        this.routeMap.showTrip(this.trips[0], from, to)
      } catch (e) {
        this.planReason = 'failed'
      } finally {
        this.planLoading = false
      }
    },
    chooseTrip(i) {
      this.tripIndex = i
      this.routeMap.showTrip(this.trips[i], this.planEnds.from, this.planEnds.to)
    },
    focusLeg(leg) {
      this.routeMap.focus(leg.type === 'ride' ? leg.points : [leg.from, leg.to])
    },
    formatMinutes(m) {
      return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`
    },
    shortName(name) {
      // "CL05 Centro 30 ⇄ Cristo Rey" -> "CL05"; "Tulum ⇄ Cobá" stays
      const m = name.match(/^(CL\d+|R\d{2,4})\b/)
      return m ? m[1] : name.replace(/\s*\(.*\)$/, '')
    },
    formatSuggestion(s) {
      if (s.field === 'price') return formatFare(s.value, this.routes.find(r => r._id === s.routeId), i18next.language)
      if (s.field === 'hours') return `${s.value.start} – ${s.value.end}`
      return `${s.value} min`
    },
    openReviewItem(item) {
      this.showReview = false
      if (item.route) this.routeMap.select(toRaw(item.route))
    },
    toggleIn(list, key) {
      const i = list.indexOf(key)
      if (i >= 0) list.splice(i, 1)
      else list.push(key)
      this.applyTagFilter()
    },
    clearTags() {
      this.activeTags = []
      this.activeModes = []
      this.showFilterMenu = false
      this.applyTagFilter()
    },
    applyTagFilter() {
      const tags = [...this.activeTags]
      const modes = [...this.activeModes]
      // a route shows if it's one of the chosen types AND has any chosen tag
      const keep = r => (!modes.length || modes.includes(r.mode || 'colectivo'))
        && (!tags.length || tags.some(k => r.tags?.includes(k)))
      this.routeMap.setFilter(tags.length || modes.length ? keep : null)
      if (tags.length || modes.length) this.routeMap.fitVisible()
    },
    // Open where the user is, if that's near any of our routes; otherwise
    // stay on the tourist corridor. Silently does nothing if location is
    // refused or unavailable.
    async locateUser() {
      try {
        const pos = await Geolocation.getCurrentPosition({ timeout: 8000, maximumAge: 10 * 60 * 1000 })
        const here = [pos.coords.latitude, pos.coords.longitude]
        this.routeMap.showLocation(here)
        if (this.routeMap.distanceToRoutes(here) < 25000) this.routeMap.goTo(here, 14)
      } catch (e) {
        console.log('no location:', e.message ?? e)
      }
    },
    // ---------- routes ----------
    async loadRoutes() {
      try {
        const res = await axios.get(this.$store.state.serverUrl + '/getRoutes')
        this.routes = res.data
        this.routeMap.setRoutes(toRaw(this.routes))
        // start on the tourist corridor if we have it, else everything
        const hasTourist = this.routes.some(r => r.tourist)
        this.routeMap.fitRoutes(r => !hasTourist || r.tourist)
        this.mapMessage = null
        this.$store.dispatch('loadAdvisories')
        this.locateUser()
      } catch (e) {
        console.log(e)
        this.mapMessage = "Couldn't load routes - is the server running?"
      }
    },
    flashMessage(text) {
      this.mapMessage = text
      clearTimeout(this.messageTimer)
      this.messageTimer = setTimeout(() => { this.mapMessage = null }, 3000)
    },
    showRoute(route) {
      this.chooser = null
      this.routeEditing = route
      this.$refs.routeViewPanel.populateInfo(route)
    },
    closeChooser() {
      this.chooser = null
      // back to the route that was open before the tap, if any
      if (this.routeMap.selected) this.$refs.routeViewPanel.populateInfo(this.routeMap.selected.route)
    },
    chooseRoute(route) {
      this.chooser = null
      this.routeMap.select(toRaw(route))
    },
    mapCentre() {
      const c = this.routeMap?.map.getCenter()
      return c ? [c.lat, c.lng] : null
    },
    searchSelect(item) {
      if (item.type === 'text') return this.search()
      if (item.type === 'route') return this.routeMap.select(toRaw(item.route))
      if (item.type === 'location') {
        this.routeMap.showLocation(item.latlng)
        return this.routeMap.goTo(item.latlng, 15)
      }
      if (item.type === 'stop' && !this.addRoute) this.routeMap.select(toRaw(item.route), { fit: false })
      this.routeMap.goTo(item.latlng, item.type === 'stop' ? 16 : 15)
    },
    async search() {
      const query = this.searchText.trim()
      if (!query) return
      // a route name or place on a route first, then anywhere
      const q = query.toLowerCase()
      // (not while drawing a route - then search just moves the map)
      const match = !this.addRoute && this.routes.find(r => [r.name, r.origin, r.destination, r.ref]
        .some(f => f && f.toLowerCase().includes(q)))
      if (match) {
        this.routeMap.select(toRaw(match))
        return
      }
      try {
        const res = await axios.post(this.$store.state.serverUrl + '/search', { query })
        if (res.data) this.routeMap.goTo([res.data.lat, res.data.lng], 15)
        else this.flashMessage(`Nothing found for "${query}"`)
      } catch (e) {
        console.log(e)
      }
    },

    // ---------- adding / editing a route ----------
    showAddRoute() {
      if (!this.actionRequiresLogin()) return
      this.addRoute = !this.addRoute
      if (this.addRoute) {
        this.$refs.addRoute.initCreateRoute()
      } else {
        this.stopEditing()
      }
    },
    editRoute() {
      this.$refs.routeViewPanel.hide()
      this.$refs.addRoute.populateInfo(this.routeEditing)
      this.addRoute = true
    },
    // dir: { leg, start, end, points, other, colour } - all optional for a fresh route
    initDirections(dir) {
      this.clearDraft()
      this.routeMap.setEditing(true)
      this.draftColour = dir?.colour
      if (dir?.other) this.routeMap.drawReference(dir.other, dir.colour)
      if (dir?.points?.length > 1) {
        // Editing an existing line: keep its shape by turning it into a few
        // draggable waypoints, so rerouting doesn't flatten it to the shortest path
        const pts = dir.points
        this.setStart(pts[0], false)
        this.setEnd(pts[pts.length - 1], false)
        simplify(pts, 40).slice(1, -1).forEach(p => this.addWaypointMarker(p, this.waypointMarkers.length))
        this.$store.commit('setDirections', { points: pts })
        this.routeMap.drawDraft(pts, this.draftColour, p => this.addWaypoint(p))
        this.routeMap.fitPoints(pts)
      } else if (dir?.start && dir?.end) {
        this.setStart(dir.start, false)
        this.setEnd(dir.end, false)
        this.findDirections()
      }
    },
    onEditClick(latlng) {
      switch (this.clickmode) {
        case 'addStart':
          this.setStart(latlng)
          if (!this.endMarker) this.$refs.addRoute.addEnd()
          break
        case 'addEnd':
          this.setEnd(latlng)
          this.$refs.addRoute.addWaypoint()
          break
        case 'addWaypoint':
          this.addWaypoint(latlng)
          break
      }
    },
    setStart(latlng, reroute = true) {
      if (this.startMarker) this.startMarker.setLatLng(latlng)
      else this.startMarker = this.routeMap.addMarker(latlng, 'start', p => this.setStart(p), 'A')
      this.$store.commit('setStartLocation', latlng)
      if (reroute) this.findDirections({ quiet: true })
    },
    setEnd(latlng, reroute = true) {
      if (this.endMarker) this.endMarker.setLatLng(latlng)
      else this.endMarker = this.routeMap.addMarker(latlng, 'end', p => this.setEnd(p), 'B')
      this.$store.commit('setEndLocation', latlng)
      if (reroute) this.findDirections({ quiet: true })
    },
    addWaypointMarker(latlng, index) {
      const marker = this.routeMap.addMarker(latlng, 'waypoint', p => {
        this.$store.commit('setWaypointLocation', { index: this.waypointMarkers.indexOf(marker), latlng: p })
        this.findDirections({ quiet: true })
      })
      // tap a waypoint to remove it
      marker.on('click', () => this.removeWaypoint(this.waypointMarkers.indexOf(marker)))
      this.waypointMarkers.splice(index, 0, marker)
      this.$store.commit('insertWaypoint', { index, latlng })
    },
    addWaypoint(latlng) {
      const s = this.$store.state
      if (!s.startLocation || !s.endLocation) return
      const index = waypointInsertIndex(s.startLocation, s.waypointLocations, s.endLocation, latlng)
      this.addWaypointMarker(latlng, index)
      this.findDirections({ quiet: true })
    },
    removeWaypoint(i) {
      if (i < 0 || i >= this.waypointMarkers.length) return
      this.routeMap.removeLayer(this.waypointMarkers[i])
      this.waypointMarkers.splice(i, 1)
      this.$store.commit('removeWaypointAtIndex', i)
      this.findDirections({ quiet: true })
    },
    async findDirections({ quiet = false } = {}) {
      const s = this.$store.state
      if (!s.startLocation || !s.endLocation) {
        if (!quiet) this.$refs.addRoute.setInstructionText('need_start')
        return
      }
      try {
        const points = await routeThrough([s.startLocation, ...s.waypointLocations, s.endLocation])
        this.$store.commit('setDirections', { points })
        this.routeMap.drawDraft(points, this.draftColour, p => this.addWaypoint(p))
      } catch (e) {
        console.log(e)
        this.$refs.addRoute.setInstructionText('error')
      }
    },
    clearDraft() {
      this.startMarker = null
      this.endMarker = null
      this.waypointMarkers = []
      this.routeMap.setEditing(false)
      this.$store.commit('clearDirections')
    },
    stopEditing() {
      this.clearDraft()
      this.clickmode = 'normal'
    },

    // ---------- account ----------
    tokenLogin() {
      const token = localStorage.getItem('loginToken')
      if (!token || token === 'null') return
      axios.post(this.$store.state.serverUrl + '/signIn', { token }).then(x => {
        this.$store.commit('setSignedInUser', x.data)
        this.signInUser()
      }).catch(error => console.log(error))
    },
    signInUser() {
      this.signedInUsername = this.$store.state.signedInUser.username
      this.$store.dispatch('loadAdvisories') // admins get the review queue too
      this.$store.dispatch('loadContributions')
    },
    signOutUser() {
      this.$store.commit('signOutUser')
      this.signedInUsername = null
      this.$store.dispatch('loadAdvisories')
    },
    actionRequiresLogin() {
      if (this.$store.state.signedInUser == null) {
        this.showLogin = true
        return false
      }
      return true
    },

    // ---------- floating panel ----------
    toggleMinimize() {
      document.getElementById('minimizableContent').classList.toggle('mini')
      this.minimized = !this.minimized
    },
    dragStart(e) {
      if (e.target !== this.dragItem) return
      this.active = true
      const p = e.type === 'touchstart' ? e.touches[0] : e
      this.initialX = p.clientX - this.xOffset
      this.initialY = p.clientY - this.yOffset
    },
    dragEnd() {
      this.initialX = this.currentX
      this.initialY = this.currentY
      this.active = false
    },
    drag(e) {
      if (!this.active) return
      e.preventDefault()
      const p = e.type === 'touchmove' ? e.touches[0] : e
      this.currentX = p.clientX - this.initialX
      this.currentY = p.clientY - this.initialY
      this.xOffset = this.currentX
      this.yOffset = this.currentY
      this.dragItem.style.transform = `translate3d(${this.currentX}px, ${this.currentY}px, 0)`
    },

    // ---------- language ----------
    setInitialLanguage() {
      const userLang = navigator.language || navigator.userLanguage || ''
      this.$refs.languageSelectElem.value = userLang.startsWith('es') ? 'es' : 'en'
      this.languageChange(this.$refs.languageSelectElem)
    },
    languageChange(element) {
      i18next.changeLanguage(element.value)
      this.lang = element.value
    },
  }
}
</script>

<style>
#map {
  position: absolute !important;
  inset: 0;
  height: 100% !important;
  z-index: 0;
}
#floating-panel {
  z-index: 1100 !important;
}
/* the page itself doesn't scroll, so a long editor form scrolls inside its own
   box (not the whole toolbar, which would clip the toolbar's dropdowns) */
.editorScroll {
  max-height: calc(100vh - 220px);
  overflow-y: auto;
}
.quietTiles {
  filter: grayscale(0.85) brightness(1.06) contrast(0.85);
}
.leaflet-interactive:focus,
.leaflet-container path:focus,
.leaflet-container svg:focus {
  outline: none;
}
.pickingPoint {
  cursor: crosshair !important;
}
.draftMarker {
  border-radius: 50%;
  border: 3px solid #fff;
  box-shadow: 0 1px 5px rgba(0, 0, 0, 0.4);
  color: #fff;
  font: bold 11px/16px sans-serif;
  text-align: center;
}
.draftMarker-start { background: #2e9e5b; }
.draftMarker-end { background: #d64545; }
.draftMarker-waypoint { background: #3366ff; border-width: 2px; }
.mapMessage {
  position: absolute;
  z-index: 1000;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  background: #fff;
  padding: 10px 16px;
  border-radius: 10px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.15);
}
.sheet {
  position: absolute;
  z-index: 1050;
  left: 10px;
  right: 10px;
  bottom: 10px;
  max-width: 400px;
  background: #fff;
  border-radius: 14px;
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.18);
  padding: 14px 16px;
  text-align: left;
}
.sheetClose {
  position: absolute;
  top: 6px;
  right: 10px;
  border: 0;
  background: none;
  font-size: 22px;
  cursor: pointer;
  color: #888;
}
.filterCluster,
.menuCluster {
  position: relative;
}
.filterCluster .functionalButton {
  position: relative;
}
.filterOn {
  background: #e3f2f2 !important;
}
.filterCount {
  position: absolute;
  top: -4px;
  right: -4px;
  min-width: 16px;
  height: 16px;
  border-radius: 8px;
  background: #158c8c;
  color: #fff;
  font-size: 10px;
  line-height: 16px;
  text-align: center;
}
.toolbarMenu {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  z-index: 1200;
  min-width: 190px;
  padding: 8px 10px;
  background: #fff;
  border-radius: 10px;
  box-shadow: 0 8px 16px rgba(0, 0, 0, 0.2);
  text-align: left;
  line-height: 1.4;
}
.filterItem {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 4px;
  font-size: 14px;
  cursor: pointer;
  white-space: nowrap;
  text-transform: none;
  letter-spacing: normal;
}
.filterHeading {
  font-size: 11px;
  color: #888;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  margin: 6px 4px 2px;
}
.filterHeading:first-child {
  margin-top: 0;
}
.modeSwatch {
  flex: none;
  width: 18px;
  height: 5px;
  border-radius: 3px;
}
.modeSwatch.rail {
  height: 6px;
  background-image: repeating-linear-gradient(90deg, transparent 0 4px, #fff 4px 7px) !important;
  background-color: #1a1a1a;
}
.clearFilter {
  margin-top: 6px;
  border: 0;
  background: none;
  color: #158c8c;
  cursor: pointer;
  padding: 4px;
  font-size: 13px;
}
.tagChip {
  flex: none;
  border: 1px solid #ddd;
  background: #fff;
  border-radius: 16px;
  padding: 4px 10px;
  font-size: 13px;
  line-height: 18px;
  cursor: pointer;
  white-space: nowrap;
}
.tagChip.on {
  background: #158c8c;
  border-color: #158c8c;
  color: #fff;
}
.menuItem {
  display: block;
  width: 100%;
  border: 0;
  background: none;
  text-align: left;
  padding: 7px 4px;
  font: inherit;
  font-size: 14px;
  cursor: pointer;
  border-radius: 6px;
  white-space: nowrap;
}
.menuItem:first-letter {
  text-transform: uppercase;
}
button.menuItem:hover {
  background: #f1f1f1;
}
.pointsItem {
  color: #158c8c;
  font-weight: 600;
  cursor: default;
}
.reviewEmpty {
  font-size: 13px;
  color: #777;
  margin: 0;
}
.tripSheet {
  max-height: 45vh;
  overflow-y: auto;
}
.tripSummary {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  border: 1px solid #eee;
  background: #fff;
  border-radius: 10px;
  padding: 8px 10px;
  margin: 0 0 6px;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.tripSummary.on {
  border-color: #158c8c;
  background: #f2fafa;
}
.tripTime {
  flex: none;
  font-weight: 600;
  font-size: 15px;
  min-width: 64px;
}
.tripRides {
  flex: 1;
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.tripChip {
  font-size: 12px;
  border-left: 4px solid #999;
  background: #f4f4f4;
  border-radius: 4px;
  padding: 1px 6px;
}
.taxiChip {
  border-left-color: #f4c430;
}
.tripChanges {
  flex: none;
  font-size: 11px;
  color: #777;
}
.tripSteps {
  list-style: none;
  padding: 0;
  margin: 8px 0;
  font-size: 13px;
}
.tripSteps li {
  padding: 7px 0 7px 10px;
  border-left: 2px dashed #bbb;
  margin-left: 6px;
  cursor: pointer;
}
.tripSteps li.ride {
  border-left: 2px solid #158c8c;
}
.rideHead {
  display: flex;
  align-items: center;
  gap: 6px;
}
.rideSub {
  color: #666;
  font-size: 12px;
}
.tripSheet .tripNote {
  font-size: 11px;
  color: #888;
  margin: 4px 0 0;
}
.chooser {
  max-height: 45vh;
  overflow-y: auto;
}
.chooserTitle {
  margin: 0 0 8px;
  font-weight: 600;
}
.chooserItem {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  border: 0;
  background: none;
  padding: 8px 4px;
  text-align: left;
  font-size: 14px;
  cursor: pointer;
  border-radius: 8px;
}
.chooserItem:hover {
  background: #f3f3f3;
}
.swatch {
  flex: none;
  width: 22px;
  height: 6px;
  border-radius: 3px;
}
</style>

<style>
/* ---------- phones: one compact toolbar floating over the map ---------- */
@media only screen and (max-width: 600px) {
  #floating-panel {
    position: fixed;
    top: 8px;
    left: 8px;
    right: 8px;
    width: auto;
    padding: 6px;
    border-radius: 12px;
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.15);
    line-height: normal;
    transform: none !important; /* no dragging the toolbar about on a phone */
  }
  #logoImage,
  #floating-panel .minimize {
    display: none !important;
  }
  #allDashboardContent,
  #minimizableContent {
    display: block;
    width: 100%;
  }
  #dashboardContent {
    flex-direction: column;
    align-items: stretch;
    width: 100%;
  }
  #searchFunction {
    width: 100%;
  }
  #searchFunction .placeSearch {
    flex: 1;
    min-width: 0;
  }
  #goToLocationInput {
    width: 100%;
    min-width: 0;
    margin: 0;
    box-sizing: border-box;
    border-radius: 8px;
    font-size: 16px; /* 16px stops iPhones zooming in on focus */
  }
  #goToLocationButton {
    margin: 0 0 0 6px;
  }
  #dashboardButtons {
    justify-content: space-between;
    align-items: center;
    margin-top: 6px;
    width: 100%;
  }
  #dashboardButtons .functionalButton {
    margin: 0;
    height: 38px;
    min-width: 44px;
  }
  .planInput {
    font-size: 16px;
  }
  /* menus open full width under the toolbar instead of off the screen edge */
  .filterCluster,
  .menuCluster {
    position: static;
  }
  .toolbarMenu {
    left: 0;
    right: 0;
    top: calc(100% + 6px);
    max-height: 65vh;
    overflow-y: auto;
  }
}
</style>
