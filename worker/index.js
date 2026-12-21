const ESPN = "https://site.api.espn.com/apis/site/v2/sports/soccer";
const ESPN_WEB = "https://site.web.api.espn.com/apis/site/v2/sports/soccer";
const TEAM_ID = "83";
const ALLOWED_LEAGUES = new Set(["esp.1", "uefa.champions", "esp.copa_del_rey", "esp.super_cup"]);
const LEAGUE_NAMES = {
  "esp.1": "LaLiga",
  "uefa.champions": "UEFA Champions League",
  "esp.copa_del_rey": "Copa del Rey",
  "esp.super_cup": "Supercopa de España"
};
const cache = new Map();
const TTL = { scores: 90_000, schedule: 90_000, standings: 15 * 60_000, squad: 10 * 60_000, news: 5 * 60_000, match: 25_000, player: 10 * 60_000 };

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "access-control-allow-origin": "*", "access-control-allow-methods": "GET, OPTIONS", "access-control-allow-headers": "Accept" } });
}
function cacheGet(key, ttl) {
  const item = cache.get(key);
  if (item && Date.now() - item.time < ttl) return item.data;
  return null;
}
async function fetchJSON(url, ttl = 30_000) {
  const old = cacheGet(url, ttl);
  if (old) return old;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14_000);
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { "User-Agent": "BarcaCommandCentre/1.0", "Accept": "application/json" } });
    if (!response.ok) throw new Error(`Upstream returned HTTP ${response.status}`);
    const data = await response.json();
    cache.set(url, { time: Date.now(), data });
    return data;
  } finally { clearTimeout(timer); }
}
const walk = (value, out = []) => {
  if (Array.isArray(value)) for (const child of value) walk(child, out);
  else if (value && typeof value === "object") { out.push(value); for (const child of Object.values(value)) walk(child, out); }
  return out;
};
const pick = (obj, ...keys) => {
  if (!obj || typeof obj !== "object") return null;
  for (const key of keys) if (obj[key] !== undefined && obj[key] !== null && obj[key] !== "") return obj[key];
  const lower = Object.fromEntries(Object.entries(obj).map(([k,v]) => [k.toLowerCase(), v]));
  for (const key of keys) if (lower[key.toLowerCase()] !== undefined && lower[key.toLowerCase()] !== null && lower[key.toLowerCase()] !== "") return lower[key.toLowerCase()];
  return null;
};
const asInt = value => { const n = Number.parseInt(String(value ?? ""), 10); return Number.isFinite(n) ? n : null; };
function scoreValue(competitor) {
  const raw = competitor?.score;
  const direct = asInt(raw);
  if (direct !== null) return direct;
  if (raw && typeof raw === "object") {
    for (const candidate of [raw.value, raw.displayValue, raw.summary, raw.score]) {
      const parsed = asInt(candidate);
      if (parsed !== null) return parsed;
    }
  }
  // Some ESPN soccer summary responses expose the two half scores as linescores.
  if (Array.isArray(competitor?.linescores) && competitor.linescores.length) {
    const values = competitor.linescores.map(line => asInt(line?.value ?? line?.displayValue));
    if (values.every(value => value !== null)) return values.reduce((sum, value) => sum + value, 0);
  }
  return null;
}
function competitorList(event, comp) {
  const choices = [comp?.competitors, event?.competitors].filter(value => Array.isArray(value) && value.length >= 2);
  if (!choices.length) return [];
  // Prefer the competitor array that actually includes score values.
  return choices.sort((a, b) => b.filter(c => scoreValue(c) !== null).length - a.filter(c => scoreValue(c) !== null).length)[0];
}
function normalizeState(statusType, statusObj) {
  const raw = String(statusType?.state || statusType?.name || "").toLowerCase();
  if (["in", "in_progress", "status_in_progress", "status_halftime", "halftime"].includes(raw) || raw.includes("in_progress") || raw.includes("halftime")) return "in";
  if (["post", "completed", "status_full_time", "status_final", "final"].includes(raw) || raw.includes("full_time") || statusType?.completed) return "post";
  if (["pre", "scheduled", "status_scheduled"].includes(raw) || raw.includes("scheduled")) return "pre";
  return statusObj?.displayClock ? "in" : "pre";
}
function competitionFor(event, fallback = "") {
  const comp = event?.competitions?.[0] || {};
  const text = JSON.stringify([event?.name, event?.league, event?.season, comp?.name, comp?.tournament, fallback]).toLowerCase();
  if (text.includes("champions league") || text.includes("uefa.champions")) return { name: LEAGUE_NAMES["uefa.champions"], code: "uefa.champions" };
  if (text.includes("copa del rey") || text.includes("esp.copa_del_rey")) return { name: LEAGUE_NAMES["esp.copa_del_rey"], code: "esp.copa_del_rey" };
  if (text.includes("supercopa") || text.includes("super cup") || text.includes("esp.super_cup")) return { name: LEAGUE_NAMES["esp.super_cup"], code: "esp.super_cup" };
  if (text.includes("laliga") || text.includes("la liga") || text.includes("esp.1") || fallback === "esp.1") return { name: LEAGUE_NAMES["esp.1"], code: "esp.1" };
  if (fallback && LEAGUE_NAMES[fallback]) return { name: LEAGUE_NAMES[fallback], code: fallback };
  return null;
}
function normalizeEvent(event, fallback = "") {
  const comp = event?.competitions?.[0] || event?.header?.competitions?.[0] || {};
  const competitors = competitorList(event, comp);
  if (competitors.length < 2) return null;
  const home = competitors.find(x => x.homeAway === "home") || competitors[0];
  const away = competitors.find(x => x.homeAway === "away") || competitors[1];
  const homeName = home?.team?.displayName || home?.team?.name || home?.team?.shortDisplayName || "Home";
  const awayName = away?.team?.displayName || away?.team?.name || away?.team?.shortDisplayName || "Away";
  if (![homeName, awayName].some(n => /barcelona|barça|barca/i.test(n))) return null;
  const competition = competitionFor(event, fallback);
  if (!competition) return null;
  const statusObj = comp.status || event.status || event.header?.competitions?.[0]?.status || {};
  const statusType = statusObj.type || {};
  const state = normalizeState(statusType, statusObj);
  const date = event.date || event.header?.date || comp.date;
  if (!date) return null;
  return {
    id: String(event.id || event.header?.id || comp.id || `${date}-${homeName}-${awayName}`),
    competition: competition.name,
    league: competition.code,
    date,
    state,
    status: statusType.shortDetail || statusType.detail || statusObj.displayClock || (state === "post" ? "Full time" : state === "in" ? "Live" : "Scheduled"),
    clock: statusObj.displayClock || "",
    home: homeName,
    away: awayName,
    homeScore: scoreValue(home),
    awayScore: scoreValue(away),
    venue: comp.venue?.fullName || comp.venue?.name || "",
    source: "ESPN public feed"
  };
}
function eventsFrom(data) {
  if (Array.isArray(data?.events)) return data.events;
  const found = walk(data).find(x => Array.isArray(x.events) && x.events.length && x.events[0]?.competitions);
  return found?.events || [];
}
function dedupeMatches(rows) {
  const byKey = new Map();
  for (const row of rows) {
    const dateKey = `${String(row.date || "").slice(0, 10)}|${String(row.home).toLowerCase()}|${String(row.away).toLowerCase()}`;
    const key = row.id || dateKey;
    const previous = byKey.get(key) || byKey.get(dateKey);
    if (!previous) { byKey.set(key, row); byKey.set(dateKey, row); continue; }
    const better = (row.homeScore !== null && row.awayScore !== null) || row.state === "in" || (row.state === "post" && previous.state !== "post");
    const merged = better ? { ...previous, ...row } : { ...row, ...previous };
    if (merged.homeScore === null) merged.homeScore = previous.homeScore;
    if (merged.awayScore === null) merged.awayScore = previous.awayScore;
    byKey.set(key, merged); byKey.set(dateKey, merged);
  }
  return [...new Set(byKey.values())].sort((a,b) => new Date(a.date)-new Date(b.date));
}
async function scheduleData() {
  // ESPN separates completed results from future fixtures on the all-team schedule.
  // Fetch both feeds and merge them so the dashboard can show both.
  const base = `${ESPN}/all/teams/${TEAM_ID}/schedule`;
  const urls = [base, `${base}?fixture=true`];
  const responses = await Promise.allSettled(urls.map(url => fetchJSON(url, TTL.schedule)));
  const rows = [];
  const failures = [];

  for (const result of responses) {
    if (result.status === "rejected") {
      failures.push(String(result.reason?.message || result.reason || "request failed"));
      continue;
    }
    rows.push(...eventsFrom(result.value).map(event => normalizeEvent(event)).filter(Boolean));
  }

  const merged = dedupeMatches(rows);
  if (!merged.length) {
    const detail = failures.length ? failures.join("; ") : "ESPN returned empty results and fixture lists";
    throw new Error(`ESPN returned no Barça schedule rows: ${detail}`);
  }
  return merged;
}
async function scoreboardRows() {
  const from = new Date(Date.now() - 14 * 86400_000).toISOString().slice(0,10).replaceAll("-", "");
  const to = new Date(Date.now() + 60 * 86400_000).toISOString().slice(0,10).replaceAll("-", "");
  const results = await Promise.allSettled([...ALLOWED_LEAGUES].map(async slug => {
    const data = await fetchJSON(`${ESPN}/${slug}/scoreboard?dates=${from}-${to}&limit=300`, TTL.scores);
    return eventsFrom(data).map(event => normalizeEvent(event, slug)).filter(Boolean);
  }));
  return results.flatMap(x => x.status === "fulfilled" ? x.value : []);
}
function summaryEvent(data, fallbackMatch) {
  const header = data?.header || data;
  const competitions = header?.competitions || data?.competitions;
  if (!Array.isArray(competitions) || !competitions.length) return null;
  return normalizeEvent({
    id: header.id || fallbackMatch.id,
    date: header.date || fallbackMatch.date,
    name: competitions[0]?.name || fallbackMatch.competition,
    competitions,
    status: competitions[0]?.status || header.status
  }, fallbackMatch.league);
}
async function fillMissingScores(rows) {
  const missing = rows.filter(m => m.state === "post" && (m.homeScore === null || m.awayScore === null)).slice(-8);
  if (!missing.length) return rows;
  const lookups = await Promise.allSettled(missing.map(async match => {
    const data = await fetchJSON(`${ESPN}/${match.league}/summary?event=${encodeURIComponent(match.id)}`, TTL.match);
    return summaryEvent(data, match);
  }));
  const replacements = new Map();
  for (const item of lookups) if (item.status === "fulfilled" && item.value && item.value.homeScore !== null && item.value.awayScore !== null) replacements.set(item.value.id, item.value);
  return rows.map(match => replacements.has(match.id) ? { ...match, ...replacements.get(match.id) } : match);
}
async function scoreData() {
  const schedules = await scheduleData().catch(() => []);
  const now = Date.now();
  const inWindow = rows => rows.filter(m => {
    const delta = now - new Date(m.date).getTime();
    return Number.isFinite(delta) && delta >= -35*24*60*60*1000 && delta <= 60*24*60*60*1000;
  });
  let rows = inWindow(schedules);
  const hasUpcoming = rows.some(m => m.state === "pre" && new Date(m.date).getTime() >= now);
  const hasLive = rows.some(m => m.state === "in");
  const completedMissingScore = rows.some(m => m.state === "post" && (m.homeScore === null || m.awayScore === null));
  const nearKickoff = rows.some(m => {
    const untilKickoff = new Date(m.date).getTime() - now;
    return Number.isFinite(untilKickoff) && untilKickoff >= -6*60*60*1000 && untilKickoff <= 18*60*60*1000;
  });

  // The all-team schedule can contain only completed fixtures for a while.
  // In that case the old logic never queried scoreboards, so the dashboard said
  // "No upcoming fixture found" even when a competition scoreboard had one.
  // Scoreboards are also checked around kick-off/live windows for fresher scores.
  if (!rows.length || !hasUpcoming || hasLive || nearKickoff || completedMissingScore) {
    const boards = await scoreboardRows().catch(() => []);
    rows = dedupeMatches([...rows, ...boards]);
    rows = inWindow(rows);
  }

  rows = await fillMissingScores(rows);
  return rows.sort((a,b) => new Date(a.date)-new Date(b.date));
}
async function standingsData(league) {
  if (!ALLOWED_LEAGUES.has(league)) throw new Error("Unsupported competition");
  const data = await fetchJSON(`https://site.api.espn.com/apis/v2/sports/soccer/${league}/standings`, TTL.standings);
  const entries = [];
  for (const obj of walk(data)) {
    if (!Array.isArray(obj.entries)) continue;
    for (const entry of obj.entries) {
      const team = entry.team || {};
      const stats = entry.stats || [];
      const get = (...aliases) => {
        const item = stats.find(s => aliases.includes(String(s.name || s.abbreviation || s.shortDisplayName || "").toLowerCase()));
        return item?.displayValue ?? item?.value ?? item?.displayName ?? "—";
      };
      if (team.displayName || team.name) entries.push({
        rank: get("rank", "position") === "—" ? entries.length+1 : get("rank", "position"),
        team: team.displayName || team.name,
        played: get("gamesplayed", "played", "gp"), won: get("wins", "w"), drawn: get("ties", "draws", "d"), lost: get("losses", "l"),
        goalsFor: get("pointsfor", "goalsfor", "gf"), goalsAgainst: get("pointsagainst", "goalsagainst", "ga"), points: get("points", "pts")
      });
    }
  }
  if (!entries.length) throw new Error("This competition table is not available from the public feed right now");
  return entries;
}
function normalizeRoster(data) {
  const players = [];
  const ids = new Set();
  for (const obj of walk(data)) {
    const id = obj.id;
    const name = obj.fullName || obj.displayName || obj.name || [obj.firstName, obj.lastName].filter(Boolean).join(" ");
    const position = typeof obj.position === "string" ? obj.position : obj.position?.displayName || obj.position?.name || obj.position?.abbreviation || "Player";
    if (!id || !name || typeof name !== "string") continue;
    // Keep athlete records even when ESPN omits a headshot or shirt number.
    const hasPlayerFields = obj.headshot || obj.jersey || obj.jerseyNumber || obj.position || obj.firstName || obj.lastName || obj.citizenship || obj.birthPlace;
    if (!hasPlayerFields) continue;
    if (ids.has(String(id))) continue;
    ids.add(String(id));
    players.push({ id: String(id), name, position, jersey: obj.jersey || obj.jerseyNumber || "", age: obj.age || null, height: obj.height || null, headshot: obj.headshot?.href || obj.headshot || "", nationality: obj.citizenship || obj.birthPlace?.country || "" });
  }
  return players.sort((a,b) => a.name.localeCompare(b.name));
}
async function squadData() {
  // Prefer the dedicated roster route, then try the team payload with roster enabled.
  const urls = [
    `${ESPN}/esp.1/teams/${TEAM_ID}/roster?limit=500`,
    `${ESPN}/esp.1/teams/${TEAM_ID}?enable=roster`
  ];
  const failures = [];
  for (const url of urls) {
    try {
      const data = await fetchJSON(url, TTL.squad);
      const players = normalizeRoster(data);
      if (players.length) return players;
      failures.push("a roster response contained no recognizable player entries");
    } catch (error) {
      failures.push(String(error?.message || error));
    }
  }
  throw new Error(`ESPN public roster feed returned no player entries. ${failures.join("; ")}`);
}
async function playerData(playerId) {
  if (!/^\d+$/.test(playerId)) throw new Error("Invalid player id");
  return fetchJSON(`https://site.web.api.espn.com/apis/common/v3/sports/soccer/esp.1/athletes/${playerId}`, TTL.player);
}
async function newsData() {
  const data = await fetchJSON(`${ESPN}/esp.1/news?limit=30&team=${TEAM_ID}`, TTL.news);
  const articles = (data.articles || []).map(article => ({
    title: article.headline || article.title || "Barça story",
    summary: article.description || article.summary || "",
    date: article.published || article.lastModified || "",
    source: article.source || "ESPN",
    url: article.links?.web?.href || article.links?.api?.news?.href || ""
  })).filter(a => a.title && a.url);
  return articles.slice(0,24);
}
async function matchData(id, league) {
  if (!/^[\w.-]{1,40}$/.test(id) || !ALLOWED_LEAGUES.has(league)) throw new Error("Invalid match request");
  return fetchJSON(`${ESPN}/${league}/summary?event=${encodeURIComponent(id)}`, TTL.match);
}

async function handle(request) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, OPTIONS", "access-control-allow-headers": "Accept", "access-control-max-age": "86400" } });
  if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
  const url = new URL(request.url);
  const type = url.searchParams.get("type") || "scores";
  try {
    let data;
    if (type === "scores") data = await scoreData();
    else if (type === "schedule") data = await scheduleData();
    else if (type === "standings") data = await standingsData(url.searchParams.get("league") || "esp.1");
    else if (type === "squad") data = await squadData();
    else if (type === "player") data = await playerData(url.searchParams.get("id") || "");
    else if (type === "news") data = await newsData();
    else if (type === "match") data = await matchData(url.searchParams.get("id") || "", url.searchParams.get("league") || "esp.1");
    else return json({ error: "Unknown data request" }, 400);
    return json({ ok: true, type, data, source: "ESPN public feed", updatedAt: new Date().toISOString() });
  } catch (error) {
    return json({ ok: false, type, error: String(error?.message || error), source: "ESPN public feed", updatedAt: new Date().toISOString() }, 502);
  }
};


export default { fetch: handle };
