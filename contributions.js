// Rider contributions: filling in missing route details (fare, hours,
// frequency), correcting them, and confirming they're still right.
//
// Nothing a rider sends edits a route directly. A suggestion is applied when
//   - a moderator accepts it, or
//   - enough different riders independently suggest the same value
//     (2 to fill an empty field, 3 to change a value that's already there,
//     so one person - or a competitor - can't flip a confirmed fare alone).
// Points are only awarded once a suggestion is accepted.

const SUGGESTIONS = 'suggestions'
const POINTS = 'points'

const POINTS_FOR = {
  add: 5,      // filled in something we didn't know
  change: 5,   // corrected something that was wrong
  confirm: 1,  // "still right"
}
const AGREE_TO_FILL = 2
const AGREE_TO_CHANGE = 3
const MAX_PENDING_PER_USER = 10
const CONFIRM_COOLDOWN_DAYS = 30   // one confirmation per field per rider per month
const MAX_CONFIRM_POINTS_PER_DAY = 20

const FIELDS = {
  price: {
    // per person, in the route's own currency (pesos unless route.currency says otherwise)
    parse(v) {
      const n = Number(v)
      if (!Number.isFinite(n) || n <= 0 || n > 2000) throw new Error('fare should be a number (per person)')
      return Math.round(n * 10) / 10
    },
    read: route => route.price ?? null,
    write: (route, v) => { route.price = v },
  },
  hours: {
    // { start: "HH:MM", end: "HH:MM" } - first and last departure
    parse(v) {
      const ok = t => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t)
      if (!v || !ok(v.start) || !ok(v.end)) throw new Error('hours should be a start and end time')
      return { start: v.start, end: v.end }
    },
    read: route => route.startTime ? { start: route.startTime, end: route.endTime } : null,
    write: (route, v) => { route.startTime = v.start; route.endTime = v.end },
  },
  frequency: {
    // minutes between departures
    parse(v) {
      const n = Number(v)
      if (!Number.isInteger(n) || n < 1 || n > 240) throw new Error('frequency should be whole minutes (1-240)')
      return n
    },
    read: route => route.frequency ?? null,
    write: (route, v) => { route.frequency = v },
  },
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const daysAgo = days => new Date(Date.now() - days * 864e5).toISOString()

module.exports = function registerContributions(app, { repo, requireUser, currentUser }) {

  async function awardPoints(userId, amount, reason, ref) {
    const user = await repo.getById(repo.collections.users, userId)
    if (!user) return
    user.points = (user.points || 0) + amount
    await repo.updateItem(repo.collections.users, user)
    await repo.insertToCollection(POINTS, { userId: String(userId), amount, reason, ref, at: new Date().toISOString() })
  }

  // Apply an accepted value to the route and pay everyone who suggested it
  async function accept(route, field, value, suggestions, decidedBy) {
    const kind = FIELDS[field].read(route) == null ? 'add' : 'change'
    FIELDS[field].write(route, value)
    route.fieldInfo = route.fieldInfo || {}
    route.fieldInfo[field] = {
      confirmedAt: new Date().toISOString(),
      confirmations: suggestions.length,
      setBy: suggestions.map(s => s.userId),
    }
    await repo.updateItem(repo.collections.routes, route)
    for (const s of suggestions) {
      s.status = 'accepted'
      s.decidedAt = new Date().toISOString()
      s.decidedBy = decidedBy
      await repo.updateItem(SUGGESTIONS, s)
      await awardPoints(s.userId, POINTS_FOR[kind], `${kind} ${field}`, String(s._id))
    }
  }

  // Riders see their own pending suggestions; moderators see everyone's
  app.get('/suggestions', requireUser(), async (req, res) => {
    const all = (await repo.getAll(SUGGESTIONS)).filter(s => s.status === 'pending')
    res.send(req.user.role === 'admin' ? all : all.filter(s => s.userId === req.user.id))
  })

  // body: { field, value }
  app.post('/routes/:id/suggest', requireUser(), async (req, res) => {
    const route = await repo.getById(repo.collections.routes, req.params.id)
    if (!route) return res.status(404).send('unknown route')
    const field = FIELDS[req.body.field]
    if (!field) return res.status(400).send('unknown field')
    let value
    try { value = field.parse(req.body.value) } catch (e) { return res.status(400).send(e.message) }

    const all = await repo.getAll(SUGGESTIONS)
    const mine = all.filter(s => s.userId === req.user.id && s.status === 'pending')
    if (mine.length >= MAX_PENDING_PER_USER) {
      return res.status(429).send('you have a lot waiting for review already - thanks! try again once some are checked')
    }
    if (same(field.read(route), value)) {
      return res.status(400).send('that matches what we already have - use "still right" instead')
    }
    // a rider gets one live suggestion per field; a new one replaces the old
    for (const s of mine.filter(s => s.routeId === String(route._id) && s.field === req.body.field)) {
      s.status = 'replaced'
      await repo.updateItem(SUGGESTIONS, s)
    }
    const suggestion = await repo.insertToCollection(SUGGESTIONS, {
      routeId: String(route._id),
      field: req.body.field,
      value,
      userId: req.user.id,
      username: req.user.username,
      status: 'pending',
      createdAt: new Date().toISOString(),
    })

    // enough riders independently said the same thing? apply it
    const agreeing = all
      .filter(s => s.status === 'pending' && s.routeId === String(route._id) && s.field === req.body.field
        && same(s.value, value) && s.userId !== req.user.id)
      .concat([suggestion])
    const needed = field.read(route) == null ? AGREE_TO_FILL : AGREE_TO_CHANGE
    if (new Set(agreeing.map(s => s.userId)).size >= needed) {
      await accept(route, req.body.field, value, agreeing, 'agreement')
      return res.send({ status: 'accepted', route })
    }
    res.send({ status: 'pending', suggestion })
  })

  // "Still right": cheap, instant, rate limited so it can't be farmed
  app.post('/routes/:id/confirm', requireUser(), async (req, res) => {
    const route = await repo.getById(repo.collections.routes, req.params.id)
    if (!route) return res.status(404).send('unknown route')
    const fieldName = req.body.field
    const field = FIELDS[fieldName]
    if (!field || field.read(route) == null) return res.status(400).send('nothing to confirm')

    const info = (route.fieldInfo = route.fieldInfo || {})[fieldName] || {}
    if ((info.setBy || []).includes(req.user.id)) {
      return res.status(400).send("you added this one - someone else needs to confirm it")
    }
    const all = await repo.getAll(SUGGESTIONS)
    const recent = all.filter(s => s.kind === 'confirm' && s.userId === req.user.id && s.routeId === String(route._id)
      && s.field === fieldName && s.createdAt > daysAgo(CONFIRM_COOLDOWN_DAYS))
    if (recent.length) return res.status(429).send('you confirmed this recently - thanks!')

    route.fieldInfo[fieldName] = {
      ...info,
      confirmedAt: new Date().toISOString(),
      confirmations: (info.confirmations || 0) + 1,
    }
    await repo.updateItem(repo.collections.routes, route)
    const record = await repo.insertToCollection(SUGGESTIONS, {
      routeId: String(route._id), field: fieldName, value: field.read(route), kind: 'confirm',
      userId: req.user.id, username: req.user.username, status: 'accepted', createdAt: new Date().toISOString(),
    })
    const today = all.filter(s => s.kind === 'confirm' && s.userId === req.user.id && s.createdAt > daysAgo(1))
    let points = 0
    if (today.length < MAX_CONFIRM_POINTS_PER_DAY) {
      points = POINTS_FOR.confirm
      await awardPoints(req.user.id, points, `confirm ${fieldName}`, String(record._id))
    }
    res.send({ route, points })
  })

  app.post('/suggestions/:id/moderate', requireUser('admin'), async (req, res) => {
    const suggestion = await repo.getById(SUGGESTIONS, req.params.id)
    if (!suggestion || suggestion.status !== 'pending') return res.status(404).send('not found')
    const route = await repo.getById(repo.collections.routes, suggestion.routeId)
    if (req.body.action === 'accept') {
      if (!route) return res.status(404).send('route is gone')
      // everyone who suggested the same value shares the credit
      const agreeing = (await repo.getAll(SUGGESTIONS)).filter(s => s.status === 'pending'
        && s.routeId === suggestion.routeId && s.field === suggestion.field && same(s.value, suggestion.value))
      await accept(route, suggestion.field, suggestion.value, agreeing, req.user.id)
      return res.send({ status: 'accepted', route })
    }
    if (req.body.action === 'reject') {
      suggestion.status = 'rejected'
      suggestion.decidedAt = new Date().toISOString()
      suggestion.decidedBy = req.user.id
      await repo.updateItem(SUGGESTIONS, suggestion)
      return res.send({ status: 'rejected' })
    }
    res.status(400).send('action must be accept or reject')
  })

  // The signed-in rider's points
  app.get('/me', requireUser(), async (req, res) => {
    const user = await repo.getById(repo.collections.users, req.user.id)
    const accepted = (await repo.getAll(SUGGESTIONS)).filter(s => s.userId === req.user.id && s.status === 'accepted')
    res.send({ username: user.username, role: user.role || 'user', points: user.points || 0, contributions: accepted.length })
  })
}
