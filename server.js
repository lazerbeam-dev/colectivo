const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');

require('dotenv').config();

const axios = require('axios');
const express = require('express');
const cors = require("cors");
const bodyParser = require('body-parser');
const sls = require('serverless-http');
const path = require('path')
const fs = require('fs');
const bcrypt = require('bcrypt')
const cookieSession = require("cookie-session");
// No Mongo configured? Fall back to JSON files in ./data so the app runs locally
const repo = process.env.MONGO_URI ? require('./repo') : require('./repo-file')
const jwt = require('jsonwebtoken');

const osrmUrl = process.env.OSRM_URL || 'https://router.project-osrm.org';
const port = process.env.PORT || 8000;
const saltRounds = 9;

const app = express()

// One failed request must never take the whole API down
process.on('unhandledRejection', err => console.log('unhandled rejection:', err?.message ?? err))

app.use(
  express.urlencoded({
    extended: true
  })
)


app.use(bodyParser.json())

var allowOrigins = ["capacitor://localhost", "http://localhost", "http://localhost:8080",
  "https://lasrutas.app", "https://www.lasrutas.app",
  // extra origins, comma-separated (e.g. a Cloudflare Pages preview URL)
  ...(process.env.CORS_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean)]
if (process.env.NODE_ENV === "development") {
  allowOrigins.push("http://localhost:8080")
}
app.use(cors({
  // allow for ios and android mobile
  origin: allowOrigins,
  optionsSuccessStatus: 200
}))

// The site and map are served by Cloudflare Pages; this server is the API only.
app.get('/favicon.ico', (req, res) => res.status(204).end())

// ---------- auth ----------
// The app sends "Authorization: Bearer <token>" once someone has signed in.
async function currentUser(req) {
  const header = req.get('Authorization') || ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : null
  if (!token) return null
  try {
    const claims = jwt.verify(token, process.env.JWS_SECRET)
    const user = await repo.getById(repo.collections.users, claims.user_id)
    return user ? { id: String(user._id), username: user.username, role: user.role || 'user' } : null
  } catch (e) {
    return null
  }
}

function requireUser(role) {
  return async (req, res, next) => {
    const user = await currentUser(req)
    if (!user) return res.status(401).send('please sign in')
    if (role && user.role !== role) return res.status(403).send('not allowed')
    req.user = user
    next()
  }
}

app.post('/saveRoute', requireUser(), async (req, res) => {
  const route = req.body
  // only moderators can mark a route as checked on the ground
  if (req.user.role !== 'admin') delete route.verified
  await repo.saveRoute(route)
  planner.invalidate()
  res.send("route saved!")
})

app.post('/likeRoute', requireUser(), async (req, res) => {
  try{
    const body = { ...req.body, userId: req.user.id } // trust the token, not the body

    const userReporting = await repo.getById(repo.collections.users, body.userId)
    const routeReporting = await repo.getById(repo.collections.routes, body.routeId)
    
    //gonna use userId a lot so
    const userId = body.userId;

    if(userReporting != null && routeReporting != null){
      // work out if we are adding like, removing like, adding dislike, removing dislike
      if(routeReporting.likes == null){
        routeReporting.likes = []
      }
      if(routeReporting.dislikes == null){
        routeReporting.dislikes = []
      }

      // if body like, we are liking, removing dislikes by same user
      if(body.like == true){
        if(!routeReporting.likes.includes(userId)){
          routeReporting.likes.push(userId)
        }
        if(routeReporting.dislikes.includes(userId)){
          routeReporting.dislikes.splice(routeReporting.dislikes.indexOf(userId), 1)
        }
      }
      // if body dislike, we are disliking, removing likes by same user
      else if(body.dislike == true){
        console.log("dislike")

        if(!routeReporting.dislikes.includes(userId)){
          routeReporting.dislikes.push(userId)
        }
        if(routeReporting.likes.includes(userId)){
          routeReporting.likes.splice(routeReporting.likes.indexOf(userId), 1)
        }
      }
      else if(body.dislike == false && body.like == false){
        console.log("neither")
        // we removing all likey feedback by user on this route
        if(routeReporting.likes.includes(userId)){
          routeReporting.likes.splice(routeReporting.likes.indexOf(userId), 1)
        }
        if(routeReporting.dislikes.includes(userId)){
          routeReporting.dislikes.splice(routeReporting.dislikes.indexOf(userId), 1)
        }
      }
      repo.updateItem(repo.collections.routes, routeReporting).then(x => {
        res.status(200).send(x)
      })
    }
  }
  catch(error){
    console.log(error)
    res.status(500).send(error)
  }
})

// A GPS trace recorded while riding a route: snap it onto roads with OSRM's
// map matching and keep both the raw and the matched line.
app.post('/saveGPS', async (req, res) => {
  try {
    const trace = req.body // [[lat, lng], ...]
    if (!Array.isArray(trace) || trace.length < 2) {
      return res.status(400).send('need at least two points')
    }
    const coords = trace.map(([lat, lng]) => `${lng},${lat}`).join(';')
    // phone GPS is noisy: let each point snap to a road up to 25 m away
    const radiuses = trace.map(() => 25).join(';')
    const url = `${osrmUrl}/match/v1/driving/${coords}?overview=full&geometries=geojson&gaps=ignore&tidy=true&radiuses=${radiuses}`
    let matched = null
    try {
      const { data } = await axios.get(url)
      if (data.code === 'Ok') {
        matched = data.matchings.flatMap(m => m.geometry.coordinates.map(([lng, lat]) => [lat, lng]))
      }
    } catch (e) {
      console.log('map matching failed', e.message)
    }
    await repo.saveGPS({ raw: trace, matched, savedAt: new Date().toISOString() })
    res.send({ matched })
  } catch (error) {
    console.log(error)
    res.status(500).send('could not save trace')
  }
})

app.get('/_health', (req, res) => {
  res.send({ "status": true })
})

app.get('/', (req, res) => res.send({ service: 'Las Rutas API', site: 'https://lasrutas.app' }))

app.post('/geocode', function (req, res) {

});

app.post('/signIn', async function (req, res) {
  try {
    let loginAttempt = req.body

    // check for token (sent JSON-encoded from localStorage, so strip the quotes)
    if(req.body.token != null && req.body.token != "null"){
      const senttoken = String(req.body.token).replace(/^"|"$/g, '')
      let claims
      try {
        claims = jwt.verify(senttoken, process.env.JWS_SECRET) // rejects expired tokens
      } catch (e) {
        return res.status(401).send("session expired")
      }
      const user = await repo.getById(repo.collections.users, claims.user_id)
      if (user && user.email == claims.email && user.token == senttoken) {
        return res.status(200).send({username: user.username, token: senttoken, id: user._id, role: user.role || 'user'});
      }
      return res.status(401).send("session expired")
    }
    // await client.connect()
    // const users = database.collection("users");

    // const query = { email: loginAttempt.email }
    // var existingUser = await users.find(query).toArray();
    if(loginAttempt.email == null){
      console.log('invalid login attempt')
      res.status(400).send("no email no token")
      return;
    }
    var existingUser = await repo.getByValue("users", "email", loginAttempt.email)
    if (existingUser.length == 1) {
      bcrypt.compare(loginAttempt.password, existingUser[0].password, function (err, result) {
        if(result === true){
          var userDetails = existingUser[0];
          const token = jwt.sign(
            { user_id: userDetails._id, email: userDetails.email },
            process.env.JWS_SECRET,
            { expiresIn: '3h' }
            )
          
          userDetails.token = token;
          userDetails.lastLogin = new Date().toUTCString();
          repo.updateItem(repo.collections.users, userDetails)

          res.status(200).send({
            id: existingUser[0]._id,
            role: existingUser[0].role || 'user',
            username: existingUser[0].username,
            token: token
          })
        }
        else{
          res.status(401).send("wrong password!")
          //res.sendStatus(500)
        }
      });
    }
    else{
      res.status(400).send("no one with that email")
    }
  }
  catch (e) {
    console.log(e)
    res.send("something went wrong")
  }
});

app.post('/signUp', async function (req, res) {
  try {
    // only take the fields we expect - never a role from the client
    let newUser = { email: req.body.email, username: req.body.username, password: req.body.password }
    var existingUser = await repo.getByValue("users", "email", req.body.email)
    if (existingUser.length > 0) {
      res.status(401).send("user already exists");
    }
    else {
      const myPlaintextPassword = newUser.password;
      bcrypt.hash(myPlaintextPassword, saltRounds, function (err, hash) {
        newUser.password = hash
        
        const result = repo.insertToCollection(repo.collections.users, newUser).then(x => 
        {
          const token = jwt.sign(
            { user_id: x._id, email: x.email },
            process.env.JWS_SECRET,
            {
              expiresIn: "2h",
            }
          );
  
          newUser.token = token;
          tokeniseduser = repo.updateItem(repo.collections.users, newUser)
          console.log('new user');
          res.status(200).send({ username: newUser.username, id: newUser._id, token })
        });
      });

    }
  }
  catch (e) {
    console.log(e)
    res.send("something went wrong")
  }
});

app.post('/getRoutesWithFilter', function (req, res) {
  console.log()
});

app.get('/getRoutes', function (req, res) {
  repo.getAllRoutes().then((got) => { res.send(JSON.stringify(got)); res.end() })
  //res.end()
});

app.post('/deleteRoute', requireUser(), async function (req, res) {
  await repo.deleteRouteById(req.body.id)
  planner.invalidate()
  res.send("delete successful")
});

// ---------- safety notes ----------
// Anyone signed in can report; only admins publish. A published note says
// what happened, when and (ideally) where it was reported, and expires after
// ADVISORY_DAYS unless an admin re-confirms it - so old scares don't linger.
const ADVISORY_DAYS = 180
const ADVISORIES = 'advisories'

function cleanAdvisory(a) {
  const { reportedBy, ...rest } = a
  return rest
}

app.get('/advisories', async (req, res) => {
  const user = await currentUser(req)
  const now = new Date().toISOString()
  const all = await repo.getAll(ADVISORIES)
  const live = all.filter(a => a.status === 'published' && a.expiresAt > now)
  if (user?.role === 'admin') {
    // admins also see what's waiting for review and what has lapsed
    const review = all.filter(a => a.status === 'pending' || (a.status === 'published' && a.expiresAt <= now))
    return res.send([...live, ...review])
  }
  res.send(live.map(cleanAdvisory))
})

app.post('/advisories', requireUser(), async (req, res) => {
  const { routeId, text, happenedOn, sourceUrl } = req.body
  const route = routeId && await repo.getById(repo.collections.routes, routeId)
  if (!route) return res.status(400).send('unknown route')
  const body = String(text || '').trim()
  if (body.length < 10 || body.length > 600) return res.status(400).send('please describe what happened (10-600 characters)')
  if (sourceUrl && !/^https?:\/\/\S+$/.test(sourceUrl)) return res.status(400).send('source must be a web link')
  const advisory = await repo.insertToCollection(ADVISORIES, {
    routeId: String(routeId),
    text: body,
    happenedOn: happenedOn ? String(happenedOn).slice(0, 10) : null,
    sourceUrl: sourceUrl || null,
    status: 'pending',
    reportedBy: req.user.id,
    createdAt: new Date().toISOString(),
  })
  res.send(cleanAdvisory(advisory))
})

app.post('/advisories/:id/moderate', requireUser('admin'), async (req, res) => {
  const advisory = await repo.getById(ADVISORIES, req.params.id)
  if (!advisory) return res.status(404).send('not found')
  const now = new Date()
  switch (req.body.action) {
    case 'publish':
    case 'reconfirm':
      advisory.status = 'published'
      advisory.confirmedAt = now.toISOString()
      advisory.confirmedBy = req.user.id
      advisory.expiresAt = new Date(now.getTime() + ADVISORY_DAYS * 864e5).toISOString()
      break
    case 'reject':
      advisory.status = 'rejected'
      advisory.confirmedBy = req.user.id
      break
    default:
      return res.status(400).send('action must be publish, reconfirm or reject')
  }
  await repo.updateItem(ADVISORIES, advisory)
  res.send(advisory)
})

// ---------- journey planner ----------
const planner = require('./planner')(app, { repo })

// ---------- rider contributions (fares, hours, frequency) and points ----------
require('./contributions')(app, { repo, requireUser, currentUser })

// Place search via OpenStreetMap's Nominatim. Their usage policy asks for an
// identifying User-Agent and at most one request a second; fine for now, but
// heavy production use needs our own geocoder or a paid provider.
app.post('/search', async function (req, res) {
  try {
    const query = String(req.body.query || '').slice(0, 200)
    if (!query) return res.send(null)
    const nominatim = async (q, extra = {}) => (await axios.get('https://nominatim.openstreetmap.org/search', {
      // Mexico only for now; add 'gt,bz' when Guatemala / Belize routes go live
      params: { q, format: 'jsonv2', limit: 5, countrycodes: 'mx', ...extra },
      headers: { 'User-Agent': 'LasRutas/0.1 (colectivo route map)' },
    })).data
    // A town and its municipality share a name, and Nominatim ranks the
    // municipality first - whose centre can be far out in the countryside
    // (Bacalar's is 30 km from the lagoon, Tulum's 30 km up the Cobá road).
    // Skip anything bigger than a town (place_rank < 16: municipality, state...).
    const lookup = async q => {
      const results = await nominatim(q)
      return results.find(r => (r.place_rank ?? 30) >= 16) || results[0]
    }
    let hit = await lookup(query)
    // people type "Zona Arqueológica de Chichén Itzá" where OSM just says "Chichén Itzá"
    const shorter = query.replace(/^(zona arqueol[oó]gica( de)?|ruinas( de)?|ruins( of)?|estaci[oó]n( de)?|terminal( de)?|playa( de)?)\s+/i, '')
    if (!hit && shorter !== query) hit = await lookup(shorter)
    res.send(hit ? { lat: Number(hit.lat), lng: Number(hit.lon), name: hit.display_name } : null)
  } catch (error) {
    console.log(error.message)
    res.status(502).send('search failed')
  }
});

// Search-as-you-type place suggestions. Nominatim's usage policy forbids
// autocomplete, so this uses Photon (komoot's OSM geocoder, built for it).
// Biased towards `lat`/`lng` (the map centre or the rider) when given.
const MEXICO_BBOX = '-118.5,14.5,-86.5,32.8'
const suggestCache = new Map()
const TOWNS = new Set(['city', 'town', 'village', 'hamlet', 'suburb', 'neighbourhood', 'quarter', 'island'])
const SIGHTS = new Set(['tourism', 'historic', 'natural', 'leisure', 'aeroway', 'railway', 'public_transport'])
const suggestRank = p => p.osm_key === 'place' && TOWNS.has(p.osm_value) ? 0
  : SIGHTS.has(p.osm_key) || p.osm_value === 'bus_station' || p.osm_value === 'ferry_terminal' ? 1 : 2
app.get('/suggest', async function (req, res) {
  const q = String(req.query.q || '').trim().slice(0, 100)
  if (q.length < 2) return res.send([])
  const lat = Number(req.query.lat), lng = Number(req.query.lng)
  const near = Number.isFinite(lat) && Number.isFinite(lng) ? { lat: lat.toFixed(2), lon: lng.toFixed(2) } : {}
  const key = `${q.toLowerCase()}|${near.lat}|${near.lon}`
  if (suggestCache.has(key)) return res.send(suggestCache.get(key))
  try {
    const { data } = await axios.get('https://photon.komoot.io/api/', {
      // a gentle bias: nearby streets shouldn't bury the town people mean
      params: { q, limit: 15, bbox: MEXICO_BBOX, ...near, location_bias_scale: 0.1, zoom: 8 },
      headers: { 'User-Agent': 'LasRutas/0.1 (colectivo route map)' },
      timeout: 5000,
    })
    const seen = new Set()
    const places = data.features
      .map(f => ({ p: f.properties, c: f.geometry.coordinates }))
      // municipalities' centres can be far from the town (see /search)
      .filter(({ p }) => p.countrycode === 'MX' && p.osm_key !== 'boundary' && p.name)
      // towns first, then sights and stations, then streets, shops and the rest
      .map((f, i) => ({ ...f, rank: suggestRank(f.p) * 100 + i }))
      .sort((a, b) => a.rank - b.rank)
      .map(({ p, c }) => {
        const where = [p.city || p.county, p.state].filter(w => w && w !== p.name)
        return { name: p.name, detail: where.join(', '), kind: p.osm_value, lat: c[1], lng: c[0] }
      })
      .filter(s => {
        const k = `${s.name}|${s.detail}`
        return !seen.has(k) && seen.add(k)
      })
      .slice(0, 6)
    if (suggestCache.size > 2000) suggestCache.clear()
    suggestCache.set(key, places)
    res.send(places)
  } catch (error) {
    console.log('suggest:', error.message)
    res.status(502).send([])
  }
});

app.listen(port, () => {
  console.log(`Success! Your application is running on port ${port}.`);
});




const beautify = filePath => {
  let data = fs.readFileSync(filePath).toString();
  let object = JSON.parse(data);
  return JSON.stringify(object, false, 3);
};

module.exports = {
  beautify,
  server: sls(app)
};
