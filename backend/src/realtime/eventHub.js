const crypto = require('crypto');

const clients = new Set();
const changeFrame = 'event: data-changed\ndata: {}\n\n';
const liveLocationFrame = 'event: live-location-changed\ndata: {}\n\n';
const liveLocations = new Map();
const liveLocationSessions = new Map();
const LIVE_LOCATION_TTL_MS = 2 * 60 * 1000;
const LIVE_SESSION_TTL_MS = 24 * 60 * 60 * 1000;

function subscribe(response, role) {
  const client = { response, role };
  clients.add(client);
  return () => clients.delete(client);
}

function publishToAdmins(frame) {
  for (const client of clients) {
    if (client.role !== 'admin') continue;
    try {
      client.response.write(frame);
    } catch (error) {
      clients.delete(client);
    }
  }
}

function publishDataChanged() {
  for (const client of clients) {
    try {
      client.response.write(changeFrame);
    } catch (error) {
      clients.delete(client);
    }
  }
}

function pruneLiveLocations() {
  const now = Date.now();
  const cutoff = now - LIVE_LOCATION_TTL_MS;
  const sessionCutoff = now - LIVE_SESSION_TTL_MS;
  let removed = false;
  for (const [userId, sessions] of liveLocationSessions) {
    for (const [sessionId, lastSeen] of sessions) {
      if (lastSeen < sessionCutoff) sessions.delete(sessionId);
    }
    if (sessions.size === 0) {
      liveLocationSessions.delete(userId);
      if (liveLocations.delete(userId)) removed = true;
    }
  }
  for (const [userId, location] of liveLocations) {
    if (location.lastSeen < cutoff) {
      liveLocations.delete(userId);
      removed = true;
    }
  }
  return removed;
}

function startLiveLocationSession(userId) {
  if (pruneLiveLocations()) publishToAdmins(liveLocationFrame);
  const sessionId = crypto.randomBytes(24).toString('hex');
  const key = String(userId);
  if (!liveLocationSessions.has(key)) liveLocationSessions.set(key, new Map());
  liveLocationSessions.get(key).set(sessionId, Date.now());
  return sessionId;
}

function setLiveLocation(user, latitude, longitude, sessionId) {
  const sessions = liveLocationSessions.get(String(user.id));
  if (!sessions || !sessions.has(sessionId)) return false;
  sessions.set(sessionId, Date.now());
  pruneLiveLocations();
  liveLocations.set(String(user.id), {
    id: user.id,
    full_name: user.full_name,
    role: user.role,
    latitude,
    longitude,
    sessionId,
    lastSeen: Date.now()
  });
  publishToAdmins(liveLocationFrame);
  return true;
}

function removeLiveLocation(userId) {
  const key = String(userId);
  liveLocationSessions.delete(key);
  const removed = liveLocations.delete(key);
  if (removed) publishToAdmins(liveLocationFrame);
}

function getLiveLocations() {
  if (pruneLiveLocations()) publishToAdmins(liveLocationFrame);
  return Array.from(liveLocations.values(), (location) => ({
    id: location.id,
    full_name: location.full_name,
    role: location.role,
    latitude: location.latitude,
    longitude: location.longitude,
    last_seen_at: new Date(location.lastSeen).toISOString()
  }));
}

const cleanupTimer = setInterval(() => {
  if (pruneLiveLocations()) publishToAdmins(liveLocationFrame);
}, 10000);
if (typeof cleanupTimer.unref === 'function') cleanupTimer.unref();

function closeAll() {
  for (const client of clients) {
    try {
      client.response.write('event: shutdown\ndata: {}\n\n');
      client.response.end();
    } catch (error) {
      clients.delete(client);
    }
  }
  clients.clear();
  liveLocations.clear();
  liveLocationSessions.clear();
}

function clearLiveLocations() {
  liveLocations.clear();
  liveLocationSessions.clear();
  publishToAdmins(liveLocationFrame);
}

module.exports = {
  subscribe,
  publishDataChanged,
  startLiveLocationSession,
  setLiveLocation,
  removeLiveLocation,
  getLiveLocations,
  clearLiveLocations,
  closeAll
};
