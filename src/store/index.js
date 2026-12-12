import Vuex from 'vuex'
import axios from 'axios'

// Route-editing state holds plain [lat, lng] arrays only; the Leaflet markers
// themselves live in HomeView (map objects don't belong in reactive state).
function freshState() {
  return {
    routes: [],
    userMode: "view",
    localServer: false,
    serverUrl: null,
    signedInUser: null,
    advisories: [], // safety notes: published ones, plus pending/lapsed ones for admins
    suggestions: [], // pending rider suggestions: your own, or everyone's for admins
    me: null,        // { points, contributions } for the signed-in rider
    startLocation: null,
    endLocation: null,
    waypointLocations: [],
    directions: null, // { points: [[lat, lng], ...] } from the router
    addingReturnDirections: false,
  }
}

const store = new Vuex.Store({
  state: freshState(),
  getters: {
    createGuid() {
      function _p8(s) {
        let p = (Math.random().toString(16) + "000000000").substring(2, 8);
        return s ? "-" + p.substring(0, 4) + "-" + p.substring(4, 4) : p;
      }
      return _p8() + _p8(true) + _p8(true) + _p8();
    }
  },
  mutations: {
    setDirections(state, newDirections) {
      state.directions = newDirections
    },
    setStartLocation(state, latlng) {
      state.startLocation = latlng
    },
    setEndLocation(state, latlng) {
      state.endLocation = latlng
    },
    insertWaypoint(state, { index, latlng }) {
      state.waypointLocations.splice(index, 0, latlng)
    },
    setWaypointLocation(state, { index, latlng }) {
      state.waypointLocations[index] = latlng
    },
    removeWaypointAtIndex(state, i) {
      state.waypointLocations.splice(i, 1)
    },
    clearDirections(state) {
      state.startLocation = null
      state.endLocation = null
      state.waypointLocations = []
      state.directions = null
    },
    setRoutes(state, newRoutes) {
      state.routes = newRoutes
    },
    setAddingReturn(state, addingReturn) {
      state.addingReturnDirections = addingReturn;
    },
    setLocalServer(state, isLocalServer) {
      state.localServer = isLocalServer
      state.serverUrl = isLocalServer ? 'http://localhost:8000' : (process.env.VUE_APP_API_URL || 'https://api.lasrutas.app')
    },
    setSignedInUser(state, user) {
      state.signedInUser = user
      if (user.token != null) {
        localStorage.setItem("loginToken", JSON.stringify(user.token));
        // every request after sign-in proves who it's from
        axios.defaults.headers.common.Authorization = `Bearer ${user.token}`
      }
    },
    signOutUser(state) {
      state.signedInUser = null
      state.suggestions = []
      state.me = null
      localStorage.setItem("loginToken", null)
      delete axios.defaults.headers.common.Authorization
    },
    setAdvisories(state, list) {
      state.advisories = list
    },
    setSuggestions(state, list) {
      state.suggestions = list
    },
    setMe(state, me) {
      state.me = me
    }
  },
  actions: {
    async loadContributions({ state, commit }) {
      if (!state.signedInUser) return
      try {
        const [s, me] = await Promise.all([
          axios.get(state.serverUrl + '/suggestions'),
          axios.get(state.serverUrl + '/me'),
        ])
        commit('setSuggestions', s.data)
        commit('setMe', me.data)
      } catch (e) {
        console.log('could not load contributions', e.message)
      }
    },
    async loadAdvisories({ state, commit }) {
      try {
        const res = await axios.get(state.serverUrl + '/advisories')
        commit('setAdvisories', res.data)
      } catch (e) {
        console.log('could not load safety notes', e.message)
      }
    },
    initialiseStore({ commit }) {
      this.replaceState(freshState())
      const h = location.hostname
      commit("setLocalServer", h === "localhost" || h === "127.0.0.1" || h === "")
    },
  },
})

// Signed in but the server says otherwise (token expired): sign out locally
// and let the app ask the user to sign in again.
axios.interceptors.response.use(r => r, error => {
  if (error.response?.status === 401 && store.state.signedInUser) {
    store.commit('signOutUser')
    window.dispatchEvent(new Event('session-expired'))
  }
  return Promise.reject(error)
})

export default store
