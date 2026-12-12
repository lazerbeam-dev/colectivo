<template>
  <div ref="contents" class="normalCursor" id="addRouteLayout">
    <h3>{{ $t(mode) }}</h3>
  <button type="button" v-show="mode == 'editRoute'" class="outlineButtonTerciary"
    @click="cancel()">
    {{ $t('cancel') }}
  </button>
  <div>
    <div>
      <span v-show="pointsOutbound != null">{{ $t('outbound_points') + ': ' + pointsOutbound?.length }}</span>
      <button class="filledButton" @click="addOutboundPoints()" v-show="pointsOutbound == null && leg == null">{{ $t('add')
      }}</button>
      <button class="outlineButtonSecondary" @click="editOutboundPoints()" v-show="pointsOutbound != null && leg == null">{{ $t('edit')
      }}</button><br>
    </div>
    <div>
      <span v-show="pointsOutbound != null">{{ $t('return_points') + ': ' + (pointsReturn?.length ?? 0) }} </span>
      <button @click="addReturnPoints()" v-show="pointsOutbound != null && pointsReturn == null && leg == null"
        class="filledButton">{{ $t('add') }}</button>
      <button @click="editReturnPoints()" v-show="pointsReturn != null && leg == null" class="outlineButtonSecondary">{{ $t('edit')
      }}</button>
    </div>

    <div id="directionsController" v-if="leg != null">
      <p class="legTitle">{{ $t(leg == 'return' ? 'drawing_return' : 'drawing_outbound') }}</p>
      <label id="instructionText">{{ $t(instructionText) }}</label>
      <div id="routeButtons">
        <button type="button" class="outlineButton" @click="addStart()" :class="{ filledButton: clickmode == 'addStart' }">
          {{ $t('add_start') }}
        </button>
        <button type="button" class="outlineButton" @click="addEnd()" :class="{ filledButton: clickmode == 'addEnd' }">
          {{ $t('add_end') }}
        </button>
        <button type="button" class="outlineButton" @click="addWaypoint()" :class="{ filledButton: clickmode == 'addWaypoint' }">
          {{ $t('add_waypoint') }}
        </button>
        <span class="tiny">{{ $t('waypoint_count', { count: intermediatePoints.length }) }}</span>
        <button type="button" class="filledButton" @click="doneLeg()" :disabled="!routePoints">
          {{ $t('done') }}
        </button>
      </div>
    </div>

  </div>
  <div id="routeCreateInfo" v-show="showDetails">

    <div class="formItems">
      <div class="formItem">
        <label>{{ $t('start_location') }}</label>
        <input class="form-control" id="start" v-model="startLocation"><br />
      </div>

      <div class="formItem">
        <label>{{ $t('end_location') }}</label>
        <input class="form-control"  id="end" v-model="endLocation"><br />
      </div>
    </div>

    <div class="formItems">

      <div class="formItem">
        <label>{{ $t('every') }}</label>
        <div class="formType">
          <input class="form-control" id="frequencySelectorInput" name="frequency" v-model="frequency">
          <p class="inputLabel">minutes</p>
        </div>
      </div>

      <div class="formItem">

        <label>{{ $t('price') }}</label>
        <div class="formType">
          <input class="form-control" v-model="price">
          <p class="inputLabel">{{ currencyWord(original, $i18next?.language) }}</p>
        </div>
      </div>

    </div>

    <div class="formItems">

      <div class="formItem">
        <label>{{ $t('start_time') }}</label>
        <input class="form-control" type="time" v-model="startTime">
      </div>

      <div class="formItem">
        <label>{{ $t('end_time') }} </label>
        <input class="form-control" type="time" v-model="endTime">
      </div>

      <div class="formItem">
        <label> {{ $t('colour') }}</label>
        <input class="form-control" id="colourPicker" type="color" v-model="color"><br />
      </div>
    </div>

    <div class="formItem tagPicker">
      <label>{{ $t('tags') }}</label>
      <div class="tagPickerChips">
        <label v-for="t in allTags" :key="t.key" class="tagChip" :class="{ on: tags.includes(t.key) }">
          <input type="checkbox" :value="t.key" v-model="tags"> {{ t.icon }} {{ tagLabel(t.key) }}
        </label>
      </div>
    </div>

  </div>
  <button @click="showDetails = !showDetails" class="outlineButton"> Details </button>
  <button id="submitRoute" @click="submitRoute()" class="filledButton" :disabled="!pointsOutbound"> {{ $t('save') }}</button>
  <div id="deleteyStuff" class="floatRight" v-show="mode == 'editRoute'">
    <button @click="showDeleteRoute = true" v-show="showDeleteRoute == false" class="functionalButton">{{ $t('delete_route') }}</button>
  <button @click="deleteRoute()" v-show="showDeleteRoute" class="functionalButton">{{ $t('confirm_delete_route') }}</button>
  <button @click="showDeleteRoute = false" v-show="showDeleteRoute" class="functionalButton">{{ $t('cancel') }}</button>

  </div>
  </div>


</template>

<script>
import axios from 'axios'
import { toRaw } from 'vue';
import { TAGS, tagLabel } from '@/tags'
import { currencyWord } from '@/currency'
export default {
  name: "AddRouteView",
  emits: ["clickmode", "directions", "removeWaypointAtIndex", "initDirections", "stopEditing"],
  data() {
    return {
      // route info
      original: null, // the route being edited, so fields we don't show survive a save
      startTime: null,
      endTime: null,
      startLocation: null,
      endLocation: null,
      price: null,
      color: "#3366ff",
      frequency: null,
      tags: [],
      pointsOutbound: null,
      pointsReturn: null,
      guid: null,
      id: null,
      // display info
      showDetails: false,
      clickmode: "normal", // normal, addStart, addEnd, addWaypoint
      leg: null,           // which leg is being drawn: null, 'outbound', 'return'
      instructionText: null,
      mode: "addRoute", // addRoute editRoute
      showDeleteRoute: false
    }
  },
  methods: {
    tagLabel,
    currencyWord,
    submitRoute() {
      if (this.guid == null) {
        this.guid = this.$store.getters.createGuid
      }
      const routeForSave = {
        ...(this.original ? toRaw(this.original) : {}),
        colour: this.color,
        startTime: this.startTime,
        endTime: this.endTime,
        origin: this.startLocation,
        destination: this.endLocation,
        points: this.pointsOutbound,
        returnPoints: this.pointsReturn,
        price: this.price,
        frequency: this.frequency,
        tags: [...this.tags],
        newId: this.guid,
        id: this.id
      }
      // a human-edited line no longer matches the imported geometry
      if (this.original && this.lineEdited) routeForSave.geometry = 'user-edited'
      delete routeForSave._id
      axios.post(this.$store.state.serverUrl + "/saveRoute", routeForSave).then(x => {
        if (x.status == 200) {
          this.setInstructionText("save_successful")
          window.location.reload()
        } else {
          this.setInstructionText("error")
        }
      }).catch(() => this.setInstructionText("error"))
    },
    findDirections() {
      this.setMode("normal")
      this.$emit("directions")
    },
    setMode(mode, text) {
      this.clickmode = mode
      this.setInstructionText(text ?? null)
      this.$emit("clickmode", mode)
    },
    addStart() {
      this.setMode("addStart", 'add_start_hint')
    },
    addEnd() {
      this.setMode("addEnd", 'add_end_hint')
    },
    addWaypoint() {
      this.setMode("addWaypoint", 'add_waypoint_hint')
    },
    setInstructionText(newText) {
      // a translation key, e.g. 'add_start_hint'
      this.instructionText = newText;
    },
    startLeg(leg, dir) {
      this.leg = leg
      this.$emit("initDirections", { leg, colour: this.color, ...dir })
      if (dir.points) this.addWaypoint()
      else if (dir.start) this.addWaypoint()
      else this.addStart()
    },
    doneLeg() {
      const pts = this.routePoints
      if (pts) {
        if (this.leg == 'return') this.pointsReturn = pts
        else this.pointsOutbound = pts
        this.lineEdited = true
      }
      this.leg = null
      this.setMode("normal")
      this.$emit("stopEditing")
    },
    cancel() {
      this.mode = "addRoute"
      this.original = null
      this.startTime = null
      this.endTime = null
      this.startLocation = null
      this.endLocation = null
      this.price = null
      this.color = "#3366ff"
      this.frequency = null
      this.tags = []
      this.pointsOutbound = null
      this.pointsReturn = null
      this.id = null
      this.guid = null
      this.leg = null
      this.lineEdited = false
      this.setMode("normal")
      this.$emit("stopEditing")
    },
    populateInfo(info) {
      const r = toRaw(info)
      this.original = r
      this.lineEdited = false
      this.startTime = r.startTime
      this.endTime = r.endTime
      this.startLocation = r.origin
      this.endLocation = r.destination
      this.price = r.price
      this.color = r.colour || "#3366ff"
      this.frequency = r.frequency
      this.tags = [...(r.tags || [])]
      this.pointsOutbound = r.points
      this.pointsReturn = r.returnPoints
      this.mode = "editRoute"
      this.showDetails = true
      this.id = r._id
      this.leg = null
    },
    addOutboundPoints() {
      this.startLeg('outbound', {})
    },
    editOutboundPoints() {
      this.startLeg('outbound', { points: this.pointsOutbound, other: this.pointsReturn })
    },
    addReturnPoints() {
      // start the return where the outbound ends, and vice versa
      const out = this.pointsOutbound
      this.startLeg('return', { start: out[out.length - 1], end: out[0], other: out })
    },
    editReturnPoints() {
      this.startLeg('return', { points: this.pointsReturn, other: this.pointsOutbound })
    },
    initCreateRoute() {
      this.cancel()
      this.addOutboundPoints()
    },
    deleteRoute() {
      axios.post(this.$store.state.serverUrl + "/deleteRoute", { id: this.id }).then(x => {
        if (x.status == 200) {
          this.setInstructionText("delete_successful")
          window.location.reload()
        } else {
          this.setInstructionText("error")
        }
      })
    }
  },
  computed: {
    allTags() {
      return TAGS
    },
    intermediatePoints() {
      return this.$store.state.waypointLocations;
    },
    routePoints() {
      return this.$store.state.directions?.points;
    },
  }
}
</script>

<style>
.tagPickerChips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.tagPickerChips input {
  display: none;
}
.legTitle {
  margin: 6px 0 2px;
  font-weight: 600;
}
</style>
