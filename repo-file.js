// File-backed stand-in for repo.js, used when no MONGO_URI is set.
// Same interface as repo.js so server.js doesn't care which one it gets.
// Data lives in ./data/<collection>.json (one JSON array per collection).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const dataDir = process.env.DATA_DIR || path.join(__dirname, 'data');

const collections = {
  users: "users",
  routes: "routes",
  gpsRoutes: "gpsRoutes"
}

function file(collection) {
  return path.join(dataDir, collection + '.json');
}

function load(collection) {
  try {
    return JSON.parse(fs.readFileSync(file(collection), 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
}

function store(collection, items) {
  fs.mkdirSync(dataDir, { recursive: true });
  const tmp = file(collection) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(items, null, 1));
  fs.renameSync(tmp, file(collection));
}

// 24 hex chars, same shape as a Mongo ObjectId so the frontend is none the wiser
function newId() {
  return crypto.randomBytes(12).toString('hex');
}

async function insertToCollection(collection, newItem) {
  const items = load(collection);
  newItem._id = newItem._id ?? newId();
  items.push(newItem);
  store(collection, items);
  return newItem;
}

async function updateItem(collection, newItem) {
  const items = load(collection);
  const i = items.findIndex(x => x._id === String(newItem._id));
  if (i >= 0) {
    items[i] = { ...newItem, _id: items[i]._id };
    store(collection, items);
  }
  return newItem;
}

async function getById(collection, id) {
  return load(collection).find(x => x._id === String(id)) ?? null;
}

async function getByValue(collection, fieldName, value) {
  return load(collection).filter(x => x[fieldName] === value);
}

async function getAll(collection) {
  return load(collection);
}

async function getAllRoutes() {
  return load(collections.routes);
}

async function getRouteById(id) {
  return getById(collections.routes, id);
}

async function getUser(id) {
  return getById(collections.users, id);
}

async function getRoutesWithinArea() {
  return getAllRoutes();
}

async function saveGPS(trace) {
  return insertToCollection(collections.gpsRoutes, trace);
}

// Mirrors repo.saveRoute: update by findId (newId), by id, or insert as new
async function saveRoute(newRoute) {
  const findId = newRoute.findId;
  delete newRoute.findId;

  if (newRoute.points?.length > 0) {
    newRoute.startLat = newRoute.points[0][0];
    newRoute.startLng = newRoute.points[0][1];
    newRoute.endLat = newRoute.points[newRoute.points.length - 1][0];
    newRoute.endLng = newRoute.points[newRoute.points.length - 1][1];
  }

  const items = load(collections.routes);
  let i = -1;
  if (findId != null) i = items.findIndex(x => x.newId === findId);
  else if (newRoute.id != null) i = items.findIndex(x => x._id === String(newRoute.id));

  if (i >= 0) {
    items[i] = { ...newRoute, _id: items[i]._id };
  } else {
    items.push({ ...newRoute, _id: newId() });
  }
  store(collections.routes, items);
}

async function deleteRouteById(id) {
  store(collections.routes, load(collections.routes).filter(x => x._id !== String(id)));
}

module.exports = {
  saveGPS,
  getUser,
  getAllRoutes,
  getAll,
  saveRoute,
  deleteRouteById,
  getRouteById,
  getRoutesWithinArea,
  getByValue,
  getById,
  insertToCollection,
  updateItem,
  collections
}
