<template>
  <div id="infoPanel" class="sheet routeSheet" v-if="route" :style="{ borderLeftColor: route.colour }">
    <button class="sheetClose" @click="$emit('close')" aria-label="close">×</button>

    <div class="badges">
      <span v-if="!route.verified" class="badge">{{ $t('unverified') }}</span>
      <span v-for="t in route.tags || []" :key="t" class="badge tag">{{ tagIcon(t) }} {{ tagLabel(t) }}</span>
    </div>
    <h2 class="routeName">{{ routeLabel(route) }}</h2>
    <div class="routeDir" v-if="route.origin && route.destination">
      {{ route.origin }} {{ route.returnPoints ? '⇄' : '→' }} {{ route.destination }}
    </div>

    <!-- safety notes: published ones for everyone, the review queue for admins -->
    <div v-for="a in routeAdvisories" :key="a._id" class="advisory" :class="{ pending: !isLive(a) }">
      <div class="advisoryText">⚠️ {{ a.text }}</div>
      <div class="advisoryMeta">
        <span v-if="a.happenedOn">{{ $t('reported') }} {{ monthYear(a.happenedOn) }}</span>
        <a v-if="a.sourceUrl" :href="a.sourceUrl" target="_blank" rel="noopener nofollow">{{ $t('source') }}</a>
        <template v-if="isAdmin">
          <span v-if="a.status === 'pending'" class="queue">{{ $t('awaiting_review') }}</span>
          <span v-else-if="!isLive(a)" class="queue">{{ $t('expired') }}</span>
          <span v-else>{{ $t('expires') }} {{ monthYear(a.expiresAt) }}</span>
        </template>
      </div>
      <div v-if="isAdmin" class="advisoryActions">
        <button v-if="a.status === 'pending'" @click="moderate(a, 'publish')">{{ $t('publish') }}</button>
        <button v-else @click="moderate(a, 'reconfirm')">{{ $t('still_true') }}</button>
        <button @click="moderate(a, 'reject')">{{ a.status === 'pending' ? $t('reject') : $t('remove') }}</button>
      </div>
    </div>
    <div v-if="liveAdvisories.length" class="officialAdvice">
      {{ $t('official_advice') }}:
      <a href="https://travel.state.gov/content/travel/en/traveladvisories/traveladvisories/mexico-travel-advisory.html" target="_blank" rel="noopener">US</a> ·
      <a href="https://www.gov.uk/foreign-travel-advice/mexico" target="_blank" rel="noopener">UK</a>
    </div>

    <!-- viewing: the facts, with gaps tappable -->
    <dl class="facts" v-if="!contributing">
      <template v-for="f in fields" :key="f.key">
        <dt>{{ f.label }}</dt>
        <dd>
          <span v-if="f.value">{{ f.value }}</span>
          <a v-else href="#" class="unknown" @click.prevent="startContributing()">{{ $t('not_known_yet') }} · {{ $t('fill_in') }}</a>
          <span v-if="f.checked" class="checked" :title="$t('confirmed_by_riders')">✓ {{ f.checked }}</span>
          <div v-for="sg in myPending(f.key)" :key="sg._id" class="pendingMine">
            {{ $t('you_said') }} {{ formatValue(f.key, sg.value) }} · {{ $t('awaiting_review') }}
          </div>
          <div v-for="sg in reviewPending(f.key)" :key="sg._id" class="pendingReview">
            {{ sg.username }}: {{ formatValue(f.key, sg.value) }}
            <button @click="moderateSuggestion(sg, 'accept')">{{ $t('accept') }}</button>
            <button @click="moderateSuggestion(sg, 'reject')">{{ $t('reject') }}</button>
          </div>
        </dd>
      </template>
      <dt>{{ $t('stops') }}</dt>
      <dd v-if="route.stopsOnly">{{ $t('stops_only', { count: stopCount }) }}</dd>
      <dd v-else>{{ stopCount ? stopCount + ' ' + $t('mapped') : $t('flag_down') }}</dd>
      <template v-if="route.operator">
        <dt>{{ $t('operator') }}</dt>
        <dd>{{ route.operator }}</dd>
      </template>
    </dl>

    <!-- contributing: fill in gaps, fix or confirm what's there -->
    <form v-else class="contribute" @submit.prevent="sendSuggestions()">
      <p class="contributeIntro">{{ $t('contribute_intro') }}</p>
      <div v-for="f in fields" :key="f.key" class="contributeRow">
        <div class="contributeLabel">{{ f.label }}</div>
        <div v-if="f.value && !changing[f.key]" class="contributeKnown">
          <span>{{ f.value }}</span>
          <button type="button" @click="confirmField(f.key)" :disabled="!!result[f.key]">{{ $t('still_right') }}</button>
          <button type="button" @click="changing[f.key] = true">{{ $t('different') }}</button>
        </div>
        <div v-else class="contributeInput">
          <template v-if="f.key === 'price'">
            <input type="number" min="1" step="0.5" inputmode="decimal" v-model="draft.price" placeholder="60"> {{ currencyWord(route, $i18next?.language) }}
          </template>
          <template v-else-if="f.key === 'hours'">
            <input type="time" v-model="draft.start"> – <input type="time" v-model="draft.end">
          </template>
          <template v-else>
            <input type="number" min="1" max="240" inputmode="numeric" v-model="draft.frequency" placeholder="20"> min
          </template>
        </div>
        <div v-if="result[f.key]" class="contributeResult" :class="{ bad: result[f.key].bad }">{{ result[f.key].text }}</div>
      </div>
      <div class="contributeButtons">
        <button type="submit" class="filledButton" :disabled="!hasDraft">{{ $t('send') }}</button>
        <button type="button" class="outlineButton" @click="contributing = false">{{ $t('done') }}</button>
      </div>
    </form>

    <p v-if="route.notes" class="notes">{{ route.notes }}</p>

    <a v-if="!contributing" href="#" class="contributeLink" @click.prevent="startContributing()">
      {{ $t('rode_it') }} · {{ $t('earn_points') }}
    </a>

    <div class="reviewInfo">
      <button class="likeButton" :class="{ active: liked }" @click="vote(!liked, false)" :title="$t('like')">
        <img class="likeImg" src="https://cdn-icons-png.flaticon.com/512/2087/2087973.png" alt="like" />
        <span class="count">{{ likes.length || '' }}</span>
      </button>
      <button class="likeButton dislikeButton" :class="{ activeDislike: disliked }" @click="vote(false, !disliked)" :title="$t('dislike')">
        <img class="likeImg" src="https://cdn-icons-png.flaticon.com/512/2107/2107616.png" alt="dislike" />
        <span class="count">{{ dislikes.length || '' }}</span>
      </button>
      <button class="editButton" v-if="$store.state.signedInUser != null" @click="$emit('editRoute')" :title="$t('suggest_edit')">
        <img class="likeImg" src="https://cdn-icons-png.flaticon.com/512/61/61456.png" alt="edit" />
      </button>
    </div>

    <div class="reportArea">
      <a v-if="!reporting && !reportSent" href="#" class="reportLink" @click.prevent="startReport()">{{ $t('report_safety') }}</a>
      <p v-if="reportSent" class="reportThanks">{{ $t('report_thanks') }}</p>
      <form v-if="reporting" class="reportForm" @submit.prevent="sendReport()">
        <p class="reportHelp">{{ $t('report_help') }}</p>
        <textarea v-model="report.text" maxlength="600" rows="3" :placeholder="$t('report_what')" required></textarea>
        <label>{{ $t('report_when') }} <input type="date" v-model="report.happenedOn" :max="today"></label>
        <input type="url" v-model="report.sourceUrl" :placeholder="$t('report_source')">
        <p v-if="reportError" class="reportError">{{ reportError }}</p>
        <div class="reportButtons">
          <button type="submit" class="filledButton">{{ $t('send') }}</button>
          <button type="button" class="outlineButton" @click="reporting = false">{{ $t('cancel') }}</button>
        </div>
      </form>
    </div>

  </div>
</template>

<script>
import axios from 'axios'
import { routeLabel } from '@/map/routeMap'
import { tagLabel, tagIcon } from '@/tags'
import { currencyWord, formatFare } from '@/currency'

export default {
  name: "RouteView",
  emits: ['goLogin', 'editRoute', 'close'],
  data() {
    return {
      route: null,
      likes: [],
      dislikes: [],
      reporting: false,
      reportSent: false,
      reportError: null,
      report: { text: '', happenedOn: '', sourceUrl: '' },
      contributing: false,
      draft: { price: '', start: '', end: '', frequency: '' },
      changing: { price: false, hours: false, frequency: false },
      result: {},
    }
  },
  computed: {
    userId() {
      return this.$store.state.signedInUser?.id
    },
    liked() {
      return this.userId != null && this.likes.includes(this.userId)
    },
    disliked() {
      return this.userId != null && this.dislikes.includes(this.userId)
    },
    isAdmin() {
      return this.$store.state.signedInUser?.role === 'admin'
    },
    routeAdvisories() {
      return this.$store.state.advisories.filter(a => a.routeId === this.route._id)
    },
    liveAdvisories() {
      return this.routeAdvisories.filter(this.isLive)
    },
    today() {
      return new Date().toISOString().slice(0, 10)
    },
    fields() {
      const r = this.route
      const checked = key => {
        const at = r.fieldInfo?.[key]?.confirmedAt
        return at ? this.monthYear(at) : null
      }
      return [
        { key: 'price', label: this.$t('price'), value: r.price != null ? this.formatValue('price', r.price) : null, checked: checked('price') },
        { key: 'hours', label: this.$t('hours'), value: r.startTime ? this.formatValue('hours', { start: r.startTime, end: r.endTime }) : null, checked: checked('hours') },
        { key: 'frequency', label: this.$t('every'), value: r.frequency ? this.formatValue('frequency', r.frequency) : null, checked: checked('frequency') },
      ]
    },
    hasDraft() {
      const d = this.draft
      return d.price !== '' || (d.start && d.end) || d.frequency !== ''
    },
    stopCount() {
      return (this.route.stops?.length || 0) + (this.route.returnStops?.length || 0)
    },
  },
  methods: {
    routeLabel,
    tagLabel,
    tagIcon,
    currencyWord,
    isLive(a) {
      return a.status === 'published' && a.expiresAt > new Date().toISOString()
    },
    monthYear(iso) {
      const lang = this.$i18next?.language || 'en'
      return new Date(iso).toLocaleDateString(lang, { month: 'short', year: 'numeric' })
    },
    startReport() {
      if (this.userId == null) {
        this.$emit('goLogin')
        return
      }
      this.report = { text: '', happenedOn: '', sourceUrl: '' }
      this.reportError = null
      this.reporting = true
    },
    async sendReport() {
      try {
        await axios.post(this.$store.state.serverUrl + '/advisories', {
          routeId: this.route._id,
          text: this.report.text,
          happenedOn: this.report.happenedOn || null,
          sourceUrl: this.report.sourceUrl || null,
        })
        this.reporting = false
        this.reportSent = true
        this.$store.dispatch('loadAdvisories')
      } catch (e) {
        this.reportError = e.response?.data || this.$t('error')
      }
    },
    async moderate(advisory, action) {
      try {
        await axios.post(`${this.$store.state.serverUrl}/advisories/${advisory._id}/moderate`, { action })
        this.$store.dispatch('loadAdvisories')
      } catch (e) {
        console.log(e)
      }
    },
    formatValue(key, v) {
      if (key === 'price') return formatFare(v, this.route, this.$i18next?.language)
      if (key === 'hours') return `${v.start} – ${v.end}`
      return `${v} min`
    },
    myPending(key) {
      const me = this.userId
      return this.$store.state.suggestions.filter(s => s.routeId === this.route._id && s.field === key && s.userId === me)
    },
    reviewPending(key) {
      if (!this.isAdmin) return []
      return this.$store.state.suggestions.filter(s => s.routeId === this.route._id && s.field === key && s.userId !== this.userId)
    },
    startContributing() {
      if (this.userId == null) {
        this.$emit('goLogin')
        return
      }
      this.draft = { price: '', start: '', end: '', frequency: '' }
      this.changing = { price: false, hours: false, frequency: false }
      this.result = {}
      this.contributing = true
    },
    applyRoute(updated) {
      // keep the map's copy of the route in step with the server
      Object.assign(this.route, updated)
    },
    async confirmField(key) {
      try {
        const res = await axios.post(`${this.$store.state.serverUrl}/routes/${this.route._id}/confirm`, { field: key })
        this.applyRoute(res.data.route)
        this.result[key] = { text: res.data.points ? this.$t('thanks_points', { n: res.data.points }) : this.$t('thanks') }
        this.$store.dispatch('loadContributions')
      } catch (e) {
        this.result[key] = { text: e.response?.data || this.$t('error'), bad: true }
      }
    },
    async sendSuggestions() {
      const d = this.draft
      const toSend = []
      if (d.price !== '') toSend.push(['price', d.price])
      if (d.start && d.end) toSend.push(['hours', { start: d.start, end: d.end }])
      if (d.frequency !== '') toSend.push(['frequency', d.frequency])
      for (const [field, value] of toSend) {
        try {
          const res = await axios.post(`${this.$store.state.serverUrl}/routes/${this.route._id}/suggest`, { field, value })
          if (res.data.status === 'accepted') {
            this.applyRoute(res.data.route)
            this.result[field] = { text: this.$t('accepted_agreed') }
          } else {
            this.result[field] = { text: this.$t('sent_for_review') }
          }
          this.changing[field] = false
          if (field === 'hours') { d.start = ''; d.end = '' } else d[field] = ''
        } catch (e) {
          this.result[field] = { text: e.response?.data || this.$t('error'), bad: true }
        }
      }
      this.$store.dispatch('loadContributions')
    },
    async moderateSuggestion(sg, action) {
      try {
        const res = await axios.post(`${this.$store.state.serverUrl}/suggestions/${sg._id}/moderate`, { action })
        if (res.data.route) this.applyRoute(res.data.route)
        this.$store.dispatch('loadContributions')
      } catch (e) {
        console.log(e)
      }
    },
    populateInfo(route) {
      this.contributing = false
      this.reporting = false
      this.reportSent = false
      this.route = route
      this.likes = [...(route.likes ?? [])]
      this.dislikes = [...(route.dislikes ?? [])]
    },
    hide() {
      this.route = null
    },
    vote(like, dislike) {
      if (this.userId == null) {
        this.$emit('goLogin')
        return
      }
      const id = this.userId
      this.likes = this.likes.filter(x => x !== id).concat(like ? [id] : [])
      this.dislikes = this.dislikes.filter(x => x !== id).concat(dislike ? [id] : [])
      // keep the map's copy in step so reopening the route shows the vote
      this.route.likes = this.likes
      this.route.dislikes = this.dislikes
      axios.post(this.$store.state.serverUrl + "/likeRoute", {
        routeId: this.route._id, userId: id, like, dislike,
      }).catch(err => console.log(err))
    },
  }
}
</script>

<style>
.routeSheet {
  border-left: 8px solid #999;
  max-height: 55vh;
  overflow-y: auto;
}
.routeSheet .badges { min-height: 4px; }
.routeSheet .badge {
  display: inline-block;
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 9px;
  background: #fff3e0;
  color: #b06000;
  margin: 0 4px 6px 0;
}
.routeSheet .badge.tag { background: #eef3f8; color: #345; }
.routeSheet .routeName { font-size: 18px; font-weight: 600; line-height: 1.25; margin: 0 24px 4px 0; }
.routeSheet .routeDir { font-size: 14px; color: #333; margin-bottom: 10px; }
.routeSheet .facts {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 4px 14px;
  margin: 0 0 10px;
  font-size: 14px;
}
.routeSheet .facts dt { color: #777; text-transform: capitalize; }
.routeSheet .facts dd { margin: 0; }
.routeSheet .unknown { color: #b06000; text-decoration: none; }
.routeSheet a.unknown:hover { text-decoration: underline; }
.routeSheet .checked { color: #2e7d32; font-size: 11px; margin-left: 6px; }
.routeSheet .pendingMine { font-size: 11px; color: #b06000; }
.routeSheet .pendingReview { font-size: 12px; color: #555; display: flex; gap: 6px; align-items: center; margin-top: 2px; }
.routeSheet .pendingReview button, .routeSheet .contributeKnown button {
  font-size: 12px; padding: 2px 8px; border-radius: 6px; border: 1px solid #ccc; background: #fff; cursor: pointer;
}
.routeSheet .contributeLink { display: block; font-size: 12px; color: #158c8c; margin: 0 0 10px; }
.routeSheet .contribute { margin: 0 0 10px; font-size: 14px; }
.routeSheet .contribute p.contributeIntro { font-size: 12px; line-height: 1.4; color: #555; margin: 0 0 8px; }
.routeSheet .contributeRow { margin-bottom: 10px; }
.routeSheet .contributeLabel { color: #777; text-transform: capitalize; font-size: 12px; margin-bottom: 2px; }
.routeSheet .contributeKnown, .routeSheet .contributeInput { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.routeSheet .contributeInput input { font: inherit; padding: 4px 6px; border: 1px solid #ccc; border-radius: 6px; width: 90px; }
.routeSheet .contributeResult { font-size: 12px; color: #2e7d32; margin-top: 2px; }
.routeSheet .contributeResult.bad { color: #c62828; }
.routeSheet .contributeButtons { display: flex; gap: 6px; }
.routeSheet .notes { font-size: 12px; color: #555; margin: 0 0 8px; }
.routeSheet .reviewInfo { display: flex; gap: 6px; align-items: center; float: none; width: auto; }
.routeSheet .likeButton, .routeSheet .editButton { float: none; display: flex; align-items: center; gap: 4px; }
.routeSheet .editButton { margin-left: auto; }
.routeSheet .count { font-size: 13px; }
.routeSheet .advisory {
  background: #fff4e5;
  border: 1px solid #f3c58a;
  border-radius: 8px;
  padding: 8px 10px;
  margin: 0 0 8px;
  font-size: 13px;
}
.routeSheet .advisory.pending { background: #f4f4f4; border-style: dashed; border-color: #bbb; }
.routeSheet .advisoryMeta { font-size: 11px; color: #777; margin-top: 4px; display: flex; gap: 8px; flex-wrap: wrap; }
.routeSheet .advisoryMeta .queue { color: #b06000; font-weight: 600; }
.routeSheet .advisoryActions { display: flex; gap: 6px; margin-top: 6px; }
.routeSheet .advisoryActions button { font-size: 12px; padding: 3px 10px; border-radius: 6px; border: 1px solid #ccc; background: #fff; cursor: pointer; }
.routeSheet .officialAdvice { font-size: 11px; color: #777; margin: -2px 0 10px; }
.routeSheet .reportArea { margin-top: 10px; font-size: 12px; }
.routeSheet .reportLink { color: #888; }
.routeSheet .reportThanks { color: #2e7d32; margin: 0; }
.routeSheet .reportForm { display: flex; flex-direction: column; gap: 6px; }
.routeSheet .reportForm textarea, .routeSheet .reportForm input { font: inherit; padding: 6px; border: 1px solid #ccc; border-radius: 6px; }
.routeSheet .reportArea p { font-size: 12px; line-height: 1.4; }
.routeSheet .reportHelp { margin: 0; color: #555; }
.routeSheet .reportError { color: #c62828; margin: 0; }
.routeSheet .reportButtons { display: flex; gap: 6px; }
</style>
