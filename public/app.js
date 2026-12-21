/* Barça Command Centre — browser edition.
   Public ESPN feed via the same-origin Netlify function. Fan data stays in this browser. */
(() => {
  'use strict';

  const API = (window.BARCA_API_BASE || '/api?');
  const TZ = 'Europe/Athens';
  const $ = (id) => document.getElementById(id);
  const safe = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const readStore = (key, fallback) => { try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch { return fallback; } };
  const writeStore = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { toast('Browser storage is full or unavailable.'); return false; } };
  const state = {
    matches: [], squad: [], profileCache: new Map(), currentPage: 'dashboard',
    currentMatch: null, filter: 'all', auto: readStore('barca_auto', true),
    theme: readStore('barca_theme', 'blaugrana'), xp: readStore('barca_xp', {xp:0, trivia:0, badges:[], lastTrivia:''}),
    watchlist: readStore('barca_watchlist', []), scouting: readStore('barca_scouting', []),
    matchdayNotes: readStore('barca_matchday_notes', ''), checklist: readStore('barca_checklist', [false,false,false,false]),
    news: [], lastScores: new Map(), lastUpdated: null, refreshBusy: false, notifEnabled: false, squadLoaded: false, squadLoading: false, newsLoaded: false, newsLoading: false, standingsLoaded: new Set()
  };

  const PAGE_META = {
    dashboard:['BLAUGRANA OPERATIONS','Command Deck'], matches:['MATCHDAY','Live & Fixtures'], matchcentre:['DEEP DIVE','Match Centre'],
    competitions:['TEAM LAB','Competitions'], squad:['FIRST TEAM','Squad & Players'], battle:['PLAYER COMPARISON','Player Battle'],
    tactics:['TACTICAL INTELLIGENCE','Formation Lab'], fan:['CULER CLUB','Fan Zone'], matchday:['PERSONAL WORKSPACE','Matchday Planner'],
    watchlist:['PERSONAL WORKSPACE','My Watchlist'], scouting:['SCOUTING DESK','Scouting Notes'], news:['CLUB HQ','News & Transfers'],
    season:['SEASON ANALYTICS','Season Lab'], trophies:['CLUB HERITAGE','Trophy Room']
  };
  const COMP_NAMES = {'esp.1':'LaLiga','uefa.champions':'UEFA Champions League','esp.copa_del_rey':'Copa del Rey','esp.super_cup':'Supercopa de España'};

  function toast(message) {
    const el = $('toast'); if (!el) return;
    el.textContent = message; el.classList.add('show');
    clearTimeout(toast.timer); toast.timer = setTimeout(() => el.classList.remove('show'), 2800);
  }
  function localDate(value, options = {}) {
    const date = new Date(value); if (Number.isNaN(date.getTime())) return 'Date unavailable';
    return new Intl.DateTimeFormat('en-GB', {timeZone:TZ, day:'2-digit', month:'short', year:'numeric', ...options}).format(date);
  }
  function localTime(value) {
    const date = new Date(value); if (Number.isNaN(date.getTime())) return 'Time TBC';
    return new Intl.DateTimeFormat('en-GB', {timeZone:TZ, hour:'2-digit', minute:'2-digit'}).format(date);
  }
  function relativeKickoff(value) {
    const ms = new Date(value).getTime() - Date.now();
    if (!Number.isFinite(ms)) return 'Kick-off TBC';
    if (ms <= 0) return 'Kick-off passed';
    const days = Math.floor(ms / 86400000), hours = Math.floor(ms % 86400000 / 3600000), minutes = Math.floor(ms % 3600000 / 60000);
    if (days) return `${days}d ${hours}h to kick-off`;
    if (hours) return `${hours}h ${minutes}m to kick-off`;
    return `${minutes}m to kick-off`;
  }
  function statusLabel(match) {
    if (match.state === 'in') return match.clock ? `LIVE · ${match.clock}` : 'LIVE';
    if (match.state === 'post') return 'FULL TIME';
    return `${localDate(match.date,{weekday:'short'})} · ${localTime(match.date)}`;
  }
  function isBarcaHome(match) { return /barcelona|barça|barca/i.test(match.home || ''); }
  function barcaScore(match) {
    const home = isBarcaHome(match);
    return home ? [match.homeScore, match.awayScore] : [match.awayScore, match.homeScore];
  }
  async function api(type, params = {}) {
    const url = new URL(API, location.origin);
    url.searchParams.set('type', type);
    for (const [k,v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
    const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 18000);
    try {
      const response = await fetch(url.toString(), {signal:controller.signal, headers:{'Accept':'application/json'}});
      let body; try { body = await response.json(); } catch { throw new Error(`Data service returned an unreadable response (${response.status}).`); }
      if (!response.ok || body.ok === false) throw new Error(body.error || `Data service unavailable (${response.status}).`);
      return body;
    } catch (error) {
      if (error.name === 'AbortError') throw new Error('The data request timed out. Try again shortly.');
      if (error instanceof TypeError) throw new Error('The live data service is not deployed yet. Deploy this site with Netlify Functions enabled.');
      throw error;
    } finally { clearTimeout(timer); }
  }
  function setFeedStatus(text, good = true) {
    $('connection-label').textContent = text;
    $('feed-status-text').textContent = good ? 'PUBLIC DATA FEED' : 'FEED NEEDS ATTENTION';
    $('source-espn').textContent = good ? 'Connected' : 'Unavailable';
    $('source-espn').style.color = good ? 'var(--green)' : '#ff8baa';
  }

  function navigate(page) {
    if (!PAGE_META[page]) return;
    state.currentPage = page;
    document.querySelectorAll('.page').forEach(el => el.classList.toggle('active', el.id === `page-${page}`));
    document.querySelectorAll('.nav-item').forEach(el => el.classList.toggle('active', el.dataset.page === page));
    $('page-eyebrow').textContent = PAGE_META[page][0]; $('page-title').textContent = PAGE_META[page][1];
    $('sidebar').classList.remove('open');
    if (page === 'fan') updateFanStats();
    if (page === 'season') renderSeason();
    if (page === 'competitions' && !state.standingsLoaded.has($('competition-select').value)) loadStandings();
    if (['squad','battle','tactics'].includes(page) && !state.squadLoaded && !state.squadLoading) loadSquad(false);
    if (page === 'news' && !state.newsLoaded && !state.newsLoading) loadNews(false);
    if (page === 'watchlist') renderWatchlist();
    if (page === 'scouting') renderScouting();
    if (page === 'matchday') loadMatchdayWorkspace();
    if (page === 'tactics') renderTactics();
    window.scrollTo({top:0, behavior:'smooth'});
  }

  function matchCard(match) {
    const date = localDate(match.date,{weekday:'short',day:'2-digit',month:'short'});
    const hasScore = Number.isFinite(match.homeScore) && Number.isFinite(match.awayScore);
    const score = hasScore ? `${match.homeScore} – ${match.awayScore}` : 'vs';
    const status = match.state === 'in' ? `<span class="live-tag">● ${safe(statusLabel(match))}</span>` : safe(match.state === 'post' ? 'Full time' : localTime(match.date));
    return `<article class="match-card" data-match-card="${safe(match.id)}" tabindex="0" role="button" aria-label="Open ${safe(match.home)} versus ${safe(match.away)}">
      <div><div class="match-comp">${safe(match.competition)}</div><div class="match-time">${safe(date)}</div></div>
      <div class="match-teams"><span class="match-team">${safe(match.home)}</span><strong class="match-score">${safe(score)}</strong><span class="match-team">${safe(match.away)}</span></div>
      <div class="match-status">${status}<div class="muted tiny">${safe(match.venue || 'Match details')}</div></div>
    </article>`;
  }
  function renderMatches() {
    const filter = $('match-filter')?.value || 'all';
    let rows = [...state.matches];
    if (filter === 'live') rows = rows.filter(m => m.state === 'in');
    if (filter === 'upcoming') rows = rows.filter(m => m.state === 'pre').sort((a,b)=>new Date(a.date)-new Date(b.date));
    if (filter === 'results') rows = rows.filter(m => m.state === 'post').sort((a,b)=>new Date(b.date)-new Date(a.date));
    if (filter === 'all') rows.sort((a,b)=>new Date(b.date)-new Date(a.date));
    $('matches-list').innerHTML = rows.length ? rows.map(matchCard).join('') : '<div class="empty-state">No Barça matches in this view right now. Try another filter or refresh the schedule.</div>';
    const live = state.matches.filter(m => m.state === 'in');
    $('live-banner').classList.toggle('hidden', !live.length);
    $('live-banner-text').textContent = live.map(m => `${m.home} ${m.homeScore ?? '—'}–${m.awayScore ?? '—'} ${m.away}`).join('  ·  ');
    fillMatchPicker();
  }
  function renderDashboard() {
    const live = state.matches.filter(m => m.state === 'in');
    const upcoming = state.matches.filter(m => m.state === 'pre' && new Date(m.date).getTime() >= Date.now()).sort((a,b)=>new Date(a.date)-new Date(b.date));
    const completed = state.matches.filter(m => m.state === 'post').sort((a,b)=>new Date(b.date)-new Date(a.date));
    const next = upcoming[0]; const latest = completed[0];
    $('stat-live').textContent = String(live.length);
    $('stat-next').textContent = next ? `${localDate(next.date,{day:'2-digit',month:'short'})} ${localTime(next.date)}` : '—';
    $('stat-next-meta').textContent = next ? `${next.competition} · ${relativeKickoff(next.date)}` : 'No upcoming fixture found';
    $('stat-squad').textContent = state.squad.length ? String(state.squad.length) : '—';
    $('stat-level').textContent = String(Math.floor(state.xp.xp / 250) + 1);
    $('stat-xp').textContent = `${state.xp.xp} XP earned`;
    const feature = live[0] || next || latest;
    $('dashboard-feature-match').innerHTML = feature ? `<div class="feature-meta">${live.length ? 'LIVE NOW' : next ? 'UP NEXT' : 'LATEST RESULT'} · ${safe(feature.competition)}</div><div class="feature-score">${safe(feature.home)} ${feature.state==='pre' ? 'vs' : `${feature.homeScore ?? '—'} – ${feature.awayScore ?? '—'}`} ${safe(feature.away)}</div><div class="feature-meta">${safe(statusLabel(feature))}${feature.state==='pre' ? ` · ${safe(relativeKickoff(feature.date))}` : ''}</div>` : '<div class="empty-state">The feed responded, but returned no Barça fixtures for this date range. Try Refresh in a moment.</div>';
    $('dashboard-results').innerHTML = completed.slice(0,5).map(m => `<div class="result-row"><div>${safe(m.home)} <span class="score">${m.homeScore ?? '—'} – ${m.awayScore ?? '—'}</span> ${safe(m.away)}<small>${safe(m.competition)} · ${safe(localDate(m.date,{day:'2-digit',month:'short'}))}</small></div></div>`).join('') || '<div class="empty-state">Recent results will appear when the schedule feed returns them.</div>';
  }
  function mergeMatches(newRows) {
    const map = new Map(state.matches.map(m => [String(m.id),m]));
    for (const row of newRows || []) {
      const old = map.get(String(row.id));
      map.set(String(row.id), {...old,...row});
    }
    state.matches = [...map.values()].sort((a,b)=>new Date(a.date)-new Date(b.date));
  }
  async function loadSchedule(showToast = false) {
    try {
      const body = await api('schedule');
      if (!Array.isArray(body.data)) throw new Error('The schedule response was not a match list.');
      mergeMatches(body.data);
      const liveCount = body.data.filter(m => m.state === 'in').length;
      const upcomingCount = body.data.filter(m => m.state === 'pre' && new Date(m.date).getTime() >= Date.now()).length;
      setFeedStatus(body.data.length ? `ESPN connected · ${body.data.length} fixtures · ${liveCount} live · ${upcomingCount} upcoming` : 'ESPN reachable · no fixtures returned', body.data.length > 0);
      renderAllMatchViews();
      if (showToast) toast('Fixtures updated.');
      return true;
    } catch (error) {
      setFeedStatus('Schedule unavailable', false);
      if (!state.matches.length) $('matches-list').innerHTML = `<div class="empty-state">${safe(error.message)}</div>`;
      if (showToast) toast(error.message);
      return false;
    }
  }
  async function refreshScores(showToast = false) {
    if (state.refreshBusy) return;
    state.refreshBusy = true; $('refresh-button').disabled = true;
    try {
      const body = await api('scores');
      if (!Array.isArray(body.data)) throw new Error('The score response was not a match list.');
      detectGoals(body.data); mergeMatches(body.data); state.lastUpdated = new Date();
      $('last-updated').textContent = `Last update: ${localTime(state.lastUpdated)}`;
      const unscoredFinals = body.data.filter(m => m.state === 'post' && (!Number.isFinite(m.homeScore) || !Number.isFinite(m.awayScore))).length;
      const liveCount = body.data.filter(m => m.state === 'in').length;
      const upcomingCount = body.data.filter(m => m.state === 'pre' && new Date(m.date).getTime() >= Date.now()).length;
      const status = !body.data.length ? 'ESPN reachable · no Barça fixtures returned' : unscoredFinals ? `ESPN reachable · ${unscoredFinals} result scores missing` : `ESPN connected · ${body.data.length} fixtures · ${liveCount} live · ${upcomingCount} upcoming`;
      setFeedStatus(status, body.data.length > 0); renderAllMatchViews();
      if (showToast) toast(body.data.length ? 'Scores refreshed.' : 'ESPN responded, but returned no Barça matches for this date range.');
    } catch (error) {
      setFeedStatus('Live feed unavailable', false);
      if (showToast) toast(error.message);
    } finally { state.refreshBusy = false; $('refresh-button').disabled = false; }
  }
  function renderAllMatchViews() { renderMatches(); renderDashboard(); renderMiniScore(); renderSeason(); }

  function fillMatchPicker() {
    const picker = $('match-picker'); if (!picker) return;
    const previous = picker.value;
    const sorted = [...state.matches].sort((a,b)=>new Date(b.date)-new Date(a.date));
    picker.innerHTML = '<option value="">Choose a Barça match</option>' + sorted.map(m => `<option value="${safe(m.id)}" data-league="${safe(m.league)}">${safe(localDate(m.date,{day:'2-digit',month:'short'}))} · ${safe(m.home)} ${m.homeScore ?? '—'}–${m.awayScore ?? '—'} ${safe(m.away)}</option>`).join('');
    if (sorted.some(m => String(m.id) === previous)) picker.value = previous;
  }
  function extractMatchEvents(data) {
    const out = []; const seen = new Set();
    const candidates = [];
    const walk = (v) => { if (!v || typeof v !== 'object') return; if (Array.isArray(v)) {v.forEach(walk);return;} candidates.push(v); Object.values(v).forEach(walk); };
    walk(data);
    for (const o of candidates) {
      const type = o.type?.text || o.type?.name || o.type || o.text || o.shortText;
      const clock = o.clock?.displayValue || o.time?.displayValue || o.minute || o.clock;
      const detail = o.text || o.shortText || o.description || o.type?.text;
      if (typeof type !== 'string' || typeof detail !== 'string') continue;
      if (!/goal|card|substitution|penalty|miss|own goal|red card|yellow card/i.test(`${type} ${detail}`)) continue;
      const key = `${clock}|${detail}`; if (seen.has(key)) continue; seen.add(key);
      out.push({time: typeof clock === 'object' ? (clock.displayValue || '') : (clock || ''), type, detail, team:o.team?.displayName || o.team?.name || ''});
    }
    return out.slice(0,40);
  }
  async function loadMatchDetail(id) {
    const match = state.matches.find(m => String(m.id) === String(id)); if (!match) return;
    state.currentMatch = match;
    $('match-detail').innerHTML = '<div class="empty-state">Loading match details…</div>';
    try {
      const body = await api('match',{id:match.id,league:match.league});
      const data = body.data || {}; const header = data.header || {};
      const details = header.competitions?.[0] || {};
      const competitors = details.competitors || [];
      const events = extractMatchEvents(data);
      const venue = details.venue?.fullName || match.venue || 'Venue not available';
      const status = details.status?.type?.detail || match.status || statusLabel(match);
      const line = competitors.map(c => ({name:c.team?.displayName || c.team?.name || 'Team',score:c.score ?? '—',side:c.homeAway}));
      const scoreMarkup = line.length >= 2 ? line.map(c => `<div class="detail-team"><span>${safe(c.name)}</span><strong>${safe(c.score)}</strong></div>`).join('') : `<div class="detail-team"><span>${safe(match.home)}</span><strong>${match.homeScore ?? '—'}</strong></div><div class="detail-team"><span>${safe(match.away)}</span><strong>${match.awayScore ?? '—'}</strong></div>`;
      $('match-detail').innerHTML = `<div class="match-detail-head"><div class="eyebrow">${safe(match.competition)} · ${safe(status)}</div><div class="match-detail-score">${scoreMarkup}</div><div class="muted tiny">${safe(localDate(match.date,{weekday:'long',day:'2-digit',month:'long'}))} · ${safe(localTime(match.date))} · ${safe(venue)}</div></div><div class="content-grid two-col"><section><h3>Match timeline</h3>${events.length ? `<div class="timeline">${events.map(e=>`<div class="timeline-item"><b>${safe(e.time || 'Event')}</b><span>${safe(e.detail)}</span><small>${safe(e.team || e.type)}</small></div>`).join('')}</div>` : '<div class="empty-state">No event timeline is available for this match yet. The feed may only provide events during or after the game.</div>'}</section><section><h3>Match information</h3><div class="detail-info"><p><b>Competition</b><span>${safe(match.competition)}</span></p><p><b>Status</b><span>${safe(status)}</span></p><p><b>Venue</b><span>${safe(venue)}</span></p><p><b>Data source</b><span>ESPN public feed</span></p></div></section></div>`;
    } catch (error) {
      $('match-detail').innerHTML = `<div class="empty-state">${safe(error.message)}<br><br>Basic score information: ${safe(match.home)} ${match.homeScore ?? '—'}–${match.awayScore ?? '—'} ${safe(match.away)}</div>`;
    }
  }

  function renderStandings(rows, league) {
    const labels = ['Pos','Team','P','W','D','L','GF','GA','Pts'];
    $('table-title').textContent = `${COMP_NAMES[league] || league} standings`;
    $('table-updated').textContent = `Updated ${localTime(new Date())}`;
    if (!rows.length) { $('standings-table').innerHTML = '<div class="empty-state">No standings are available for this competition right now.</div>'; return; }
    $('standings-table').innerHTML = `<table class="data-table"><thead><tr>${labels.map(l=>`<th>${l}</th>`).join('')}</tr></thead><tbody>${rows.map((r,i)=>`<tr class="${/barcelona/i.test(r.team)?'highlight-row':''}"><td>${safe(r.rank ?? i+1)}</td><td><b>${safe(r.team)}</b></td><td>${safe(r.played)}</td><td>${safe(r.won)}</td><td>${safe(r.drawn)}</td><td>${safe(r.lost)}</td><td>${safe(r.goalsFor)}</td><td>${safe(r.goalsAgainst)}</td><td><b>${safe(r.points)}</b></td></tr>`).join('')}</tbody></table>`;
  }
  async function loadStandings() {
    const league = $('competition-select').value;
    $('standings-table').innerHTML = '<div class="empty-state">Loading table…</div>';
    try { const body = await api('standings',{league}); renderStandings(body.data || [],league); state.standingsLoaded.add(league); }
    catch (error) { $('standings-table').innerHTML = `<div class="empty-state">${safe(error.message)}</div>`; }
  }

  function normalizePlayerStats(data) {
    const stats = []; const seen = new Set();
    const walk = (v) => { if (!v || typeof v !== 'object') return; if (Array.isArray(v)) {v.forEach(walk);return;} const label = v.displayName || v.name || v.abbreviation; const val = v.displayValue ?? v.value ?? v.formattedValue; if (label && val !== undefined && (typeof val === 'string' || typeof val === 'number')) { const key = `${label}:${val}`; if (!seen.has(key)) {seen.add(key);stats.push({label:String(label),value:String(val)});} } Object.values(v).forEach(walk); };
    walk(data); return stats.slice(0,35);
  }
  function populatePlayerSelects() {
    for (const id of ['battle-a','battle-b']) {
      const el = $(id); const prev = el.value;
      el.innerHTML = '<option value="">Choose player</option>' + state.squad.map(p=>`<option value="${safe(p.id)}">${safe(p.name)}</option>`).join('');
      if (state.squad.some(p=>p.id===prev)) el.value = prev;
    }
  }
  function playerCard(p) {
    const initials = p.name.split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase();
    const avatar = p.headshot ? `<img src="${safe(p.headshot)}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{textContent:'${safe(initials)}'}))">` : `<span>${safe(initials)}</span>`;
    return `<button class="player-card" data-player-id="${safe(p.id)}"><div class="player-avatar">${avatar}</div><h3>${safe(p.name)}</h3><p>${safe(p.position)} ${p.jersey ? `· #${safe(p.jersey)}`:''}</p><small class="muted">Open profile →</small></button>`;
  }
  function renderSquad() {
    const q = $('squad-search').value.trim().toLowerCase();
    const rows = state.squad.filter(p=>p.name.toLowerCase().includes(q) || p.position.toLowerCase().includes(q));
    $('squad-grid').innerHTML = rows.length ? rows.map(playerCard).join('') : '<div class="empty-state">No matching players. Load the squad or change your search.</div>';
    populatePlayerSelects(); $('stat-squad').textContent = state.squad.length ? String(state.squad.length) : '—';
  }
  async function loadSquad(showToast = false) {
    if (state.squadLoading) return;
    state.squadLoading = true;
    $('squad-grid').innerHTML = '<div class="empty-state">Loading first-team roster…</div>';
    try {
      const body = await api('squad'); state.squad = (body.data || []).map(p=>({...p,id:String(p.id),name:p.name || p.displayName || 'Player',position:p.position || 'Player'})); state.squadLoaded = true;
      renderSquad(); renderTactics(); if (showToast) toast(`Loaded ${state.squad.length} squad entries.`);
    } catch (error) { $('squad-grid').innerHTML = `<div class="empty-state">${safe(error.message)}</div>`; }
    finally { state.squadLoading = false; }
  }
  async function getPlayerProfile(id) {
    if (state.profileCache.has(id)) return state.profileCache.get(id);
    const body = await api('player',{id}); state.profileCache.set(id,body.data); return body.data;
  }
  async function openPlayer(id) {
    const p = state.squad.find(x=>x.id===String(id)); if (!p) return;
    const modal = $('player-modal'); modal.classList.remove('hidden'); modal.setAttribute('aria-hidden','false');
    $('player-modal-content').innerHTML = `<div class="modal-head"><h2>${safe(p.name)}</h2><button class="modal-close" data-modal-close>×</button></div><p class="muted">${safe(p.position)} · ${p.jersey ? `#${safe(p.jersey)}` : 'First team'}</p><div class="empty-state">Loading public player profile…</div>`;
    try {
      const data = await getPlayerProfile(p.id); const stats = normalizePlayerStats(data);
      const headshot = p.headshot ? `<img class="modal-player-photo" src="${safe(p.headshot)}" alt="${safe(p.name)}">` : '';
      $('player-modal-content').innerHTML = `<div class="modal-head"><h2>${safe(p.name)}</h2><button class="modal-close" data-modal-close>×</button></div><div class="modal-player-top">${headshot}<div><b>${safe(p.position)}</b><p class="muted tiny">${p.jersey ? `Squad number ${safe(p.jersey)}` : 'Squad profile'} ${p.nationality ? `· ${safe(p.nationality)}`:''}</p></div></div><h3>Available public profile data</h3>${stats.length ? `<div class="profile-stat-grid">${stats.slice(0,20).map(s=>`<div><span>${safe(s.label)}</span><b>${safe(s.value)}</b></div>`).join('')}</div>` : '<div class="empty-state">ESPN did not return player season statistics for this profile. No values have been guessed.</div>'}<p class="muted tiny">Source: ESPN public profile feed. Values vary by player and competition.</p>`;
    } catch (error) { $('player-modal-content').innerHTML = `<div class="modal-head"><h2>${safe(p.name)}</h2><button class="modal-close" data-modal-close>×</button></div><div class="empty-state">${safe(error.message)}</div>`; }
  }
  async function comparePlayers() {
    const aId = $('battle-a').value, bId = $('battle-b').value;
    if (!aId || !bId || aId === bId) { toast('Choose two different players.'); return; }
    $('battle-result').innerHTML = '<div class="empty-state">Fetching the two public player profiles…</div>';
    const a = state.squad.find(p=>p.id===aId), b = state.squad.find(p=>p.id===bId);
    try {
      const [da,db] = await Promise.all([getPlayerProfile(aId),getPlayerProfile(bId)]);
      const sa = normalizePlayerStats(da), sb = normalizePlayerStats(db);
      const mapA = new Map(sa.map(x=>[x.label.toLowerCase(),x.value])); const mapB = new Map(sb.map(x=>[x.label.toLowerCase(),x.value]));
      const keys = [...new Set([...mapA.keys(),...mapB.keys()])].slice(0,18);
      $('battle-result').innerHTML = `<div class="battle-compare-grid"><div class="battle-player"><h3>${safe(a.name)}</h3><p class="muted tiny">${safe(a.position)}</p>${keys.map(k=>`<div class="metric"><span>${safe(k)}</span><b>${safe(mapA.get(k) ?? '—')}</b></div>`).join('') || '<p class="muted">No statistics returned.</p>'}</div><div class="battle-player"><h3>${safe(b.name)}</h3><p class="muted tiny">${safe(b.position)}</p>${keys.map(k=>`<div class="metric"><span>${safe(k)}</span><b>${safe(mapB.get(k) ?? '—')}</b></div>`).join('') || '<p class="muted">No statistics returned.</p>'}</div></div><p class="muted tiny">Only fields returned by the public player profiles are shown. A dash means that source did not provide the value.</p>`;
    } catch (error) { $('battle-result').innerHTML = `<div class="empty-state">${safe(error.message)}</div>`; }
  }

  const FORMATIONS = {
    '4-3-3':{lines:[['F',3],['M',3],['D',4],['G',1]],title:'Balanced width and pressing',text:'Three forwards lead the press, three midfielders connect possession, and four defenders protect the goalkeeper.'},
    '4-2-3-1':{lines:[['F',1],['M',3],['M',2],['D',4],['G',1]],title:'Double pivot and creative line',text:'One forward leads the attack, three attacking midfielders support, and two deeper midfielders protect the defence.'},
    '3-4-3':{lines:[['F',3],['M',4],['D',3],['G',1]],title:'Wide overloads and front three',text:'Three forwards lead the attack, four midfielders add width, and three defenders protect the goalkeeper.'}
  };
  function positionGroup(position) {
    const value = String(position || '').toLowerCase();
    if (/goalkeeper|\bkeeper\b|\bgk\b/.test(value)) return 'G';
    if (/defend|\bback\b|\bcb\b|\bfb\b/.test(value)) return 'D';
    if (/midfield|\bmid\b/.test(value)) return 'M';
    if (/forward|striker|winger|attacker|\bst\b|\blw\b|\brw\b/.test(value)) return 'F';
    return '';
  }
  function renderTactics() {
    const formation = $('formation-select').value || '4-3-3'; const config = FORMATIONS[formation] || FORMATIONS['4-3-3'];
    const available = {G:[],D:[],M:[],F:[]};
    state.squad.forEach(p=>{const group=positionGroup(p.position);if(group) available[group].push(p);});
    Object.values(available).forEach(group=>group.sort((a,b)=>(Number(a.jersey)||999)-(Number(b.jersey)||999)));
    const used = new Set();
    const rows = config.lines.map(([group,count])=>{
      const players = available[group].filter(p=>!used.has(p.id)).slice(0,count);
      players.forEach(p=>used.add(p.id));
      return {group,count,players};
    });
    $('pitch-players').innerHTML = rows.map(({group,count,players})=>`<div class="pitch-row">${Array.from({length:count},(_,i)=>{const p=players[i];const label=p ? p.name.split(' ').slice(-1)[0] : '—';return `<div class="pitch-player"><i>${p?.jersey ? safe(p.jersey) : '·'}</i><span>${safe(label)}</span></div>`;}).join('')}</div>`).join('');
    const placed = [...used].length;
    $('formation-notes').innerHTML = `<h3>${safe(formation)} · ${safe(config.title)}</h3><p>${safe(config.text)}</p><p class="muted tiny">${placed ? `Showing ${placed} players placed by their listed roster positions. This is a sample formation, not a confirmed starting XI.` : 'Load the squad to place players by their listed positions.'}</p>`;
  }

  const TRIVIA = [
    {q:'What is FC Barcelona’s home stadium?',a:['Camp Nou','Santiago Bernabéu','Metropolitano','Mestalla'],correct:0,why:'Camp Nou has been Barça’s historic home.'},
    {q:'Which colours are traditionally associated with Barça?',a:['Black and white','Blaugrana','Green and gold','Orange and purple'],correct:1,why:'Blaugrana refers to the club’s blue and garnet colours.'},
    {q:'What does “Més que un club” mean?',a:['More than a club','Play beautiful football','Together forever','The best team'],correct:0,why:'It means “More than a club”.'},
    {q:'Which competition is Spain’s main domestic cup?',a:['Copa del Rey','Europa League','FA Cup','Coppa Italia'],correct:0,why:'Copa del Rey is Spain’s national cup competition.'},
    {q:'Which position usually wears the number 1 shirt?',a:['Striker','Goalkeeper','Winger','Centre-back'],correct:1,why:'The number 1 is traditionally associated with goalkeepers.'},
    {q:'What is the name of Barça’s famous youth academy?',a:['La Masia','The Factory','Cantera Real','La Fábrica'],correct:0,why:'La Masia is the name associated with Barça’s academy.'},
    {q:'Which city is FC Barcelona based in?',a:['Madrid','Seville','Barcelona','Valencia'],correct:2,why:'The club is based in Barcelona, Catalonia.'},
    {q:'What is a hat-trick in football?',a:['Three goals by one player','Three yellow cards','Three wins in a row','Three substitutions'],correct:0,why:'A hat-trick is when one player scores three goals in a match.'}
  ];
  function levelName(xp) { const level = Math.floor(xp/250)+1; return level >= 10 ? 'Barça Icon' : level >= 7 ? 'Legend Culer' : level >= 4 ? 'Super Culer' : level >= 2 ? 'Culer Regular' : 'New Culer'; }
  function updateFanStats() {
    $('fan-xp').textContent = `${state.xp.xp} XP`; $('fan-level').textContent = levelName(state.xp.xp);
    $('fan-level-number').textContent = String(Math.floor(state.xp.xp/250)+1); $('fan-trivia-count').textContent = String(state.xp.trivia);
    const badges = [...new Set(state.xp.badges || [])]; $('fan-badges').textContent = String(badges.length);
    $('stat-level').textContent = String(Math.floor(state.xp.xp/250)+1); $('stat-xp').textContent = `${state.xp.xp} XP earned`;
  }
  function awardXP(amount, badge) {
    state.xp.xp += amount; if (badge && !state.xp.badges.includes(badge)) state.xp.badges.push(badge);
    writeStore('barca_xp',state.xp); updateFanStats(); toast(`+${amount} XP earned${badge ? ` · ${badge} badge unlocked` : ''}`);
  }
  function startTrivia() {
    const q = TRIVIA[Math.floor(Math.random()*TRIVIA.length)];
    $('trivia-box').innerHTML = `<div class="trivia-question">${safe(q.q)}</div><div class="trivia-options">${q.a.map((a,i)=>`<button data-trivia-answer="${i}">${safe(a)}</button>`).join('')}</div><div id="trivia-feedback" class="muted tiny">Choose your answer.</div>`;
    $('trivia-box').dataset.correct = q.correct; $('trivia-box').dataset.why = q.why;
  }
  function answerTrivia(index) {
    const box = $('trivia-box'); if (box.dataset.answered === 'yes') return; box.dataset.answered = 'yes';
    const correct = Number(box.dataset.correct) === Number(index); const feedback = $('trivia-feedback');
    if (correct) {
      const today = new Date().toISOString().slice(0,10);
      if (state.xp.lastTrivia !== today) { state.xp.trivia += 1; state.xp.lastTrivia = today; awardXP(25,'Trivia Rookie'); }
      else toast('Correct! Daily trivia XP already claimed.');
      feedback.textContent = `Correct! ${box.dataset.why}`; feedback.style.color = 'var(--green)';
    } else { feedback.textContent = `Not quite. ${box.dataset.why}`; feedback.style.color = '#ff9bb4'; }
    $('trivia-box').insertAdjacentHTML('beforeend','<button class="secondary-button" id="trivia-again">Another question</button>');
    writeStore('barca_xp',state.xp); updateFanStats();
  }
  function penaltyShootout() {
    let shots = 0, goals = 0; const box = $('penalty-box');
    const update = () => { box.innerHTML = `<div class="panel-heading"><div><div class="eyebrow">CULER CHALLENGE</div><h3>Penalty shootout</h3></div><span class="small-pill">${shots}/5 shots</span></div><div class="penalty-score">${goals} <small>GOALS</small></div>${shots < 5 ? '<p class="muted">Pick a corner for your next shot.</p><div class="penalty-choices"><button data-shot="left">Left</button><button data-shot="centre">Centre</button><button data-shot="right">Right</button></div>' : `<p>${goals >= 4 ? 'Clinical finishing!' : goals >= 2 ? 'Solid effort!' : 'Keep practising!'}</p><button class="secondary-button" id="penalty-again">Play again</button>`}`; };
    box.dataset.shots='0'; box.dataset.goals='0'; update();
  }
  function takePenalty(choice) {
    const box=$('penalty-box'); let shots=Number(box.dataset.shots||0), goals=Number(box.dataset.goals||0); if(shots>=5)return;
    const keeper=['left','centre','right'][Math.floor(Math.random()*3)]; if(choice!==keeper)goals++;
    shots++; box.dataset.shots=shots; box.dataset.goals=goals;
    if(shots===5){ awardXP(goals*5,goals===5?'Perfect Penalty':'Penalty Player'); }
    penaltyShootoutRender();
  }
  function penaltyShootoutRender() {
    const box=$('penalty-box'); const shots=Number(box.dataset.shots||0), goals=Number(box.dataset.goals||0);
    box.innerHTML=`<div class="panel-heading"><div><div class="eyebrow">CULER CHALLENGE</div><h3>Penalty shootout</h3></div><span class="small-pill">${shots}/5 shots</span></div><div class="penalty-score">${goals} <small>GOALS</small></div>${shots<5?'<p class="muted">Pick a corner for your next shot.</p><div class="penalty-choices"><button data-shot="left">Left</button><button data-shot="centre">Centre</button><button data-shot="right">Right</button></div>':`<p>${goals>=4?'Clinical finishing!':goals>=2?'Solid effort!':'Keep practising!'}</p><button class="secondary-button" id="penalty-again">Play again</button>`}`;
    box.dataset.shots=shots;box.dataset.goals=goals;
  }

  function renderSavedList(container, rows, type) {
    if (!rows.length) { container.innerHTML = '<div class="empty-state">Nothing saved yet. Add your first entry above.</div>'; return; }
    container.innerHTML = rows.map((r,i)=>`<article class="saved-item"><div><strong>${safe(r.name)}</strong><p>${safe([r.position,r.priority,r.note].filter(Boolean).join(' · '))}</p>${r.notes ? `<p>${safe(r.notes)}</p>`:''}</div><button data-delete-type="${type}" data-index="${i}" aria-label="Delete entry">Remove</button></article>`).join('');
  }
  function renderWatchlist() { renderSavedList($('watchlist-items'),state.watchlist,'watch'); }
  function renderScouting() { renderSavedList($('scouting-list'),state.scouting,'scout'); }
  function loadMatchdayWorkspace() {
    $('matchday-notes').value=state.matchdayNotes;
    [...$('matchday-checklist').querySelectorAll('input[type="checkbox"]')].forEach((el,i)=>el.checked=!!state.checklist[i]);
  }
  function saveMatchday() {
    state.matchdayNotes=$('matchday-notes').value;
    state.checklist=[...$('matchday-checklist').querySelectorAll('input[type="checkbox"]')].map(x=>x.checked);
    writeStore('barca_matchday_notes',state.matchdayNotes);writeStore('barca_checklist',state.checklist);
    $('matchday-saved').textContent=`Saved locally at ${localTime(new Date())}`;toast('Matchday workspace saved on this browser.');
  }
  function addWatch() {
    const name=$('watch-name').value.trim(),note=$('watch-note').value.trim();if(!name){toast('Enter a player name first.');return;}
    state.watchlist.push({name,note});writeStore('barca_watchlist',state.watchlist);$('watch-name').value='';$('watch-note').value='';renderWatchlist();toast('Player added to your watchlist.');
  }
  function addScout() {
    const name=$('scout-name').value.trim();if(!name){toast('Enter a player or prospect name first.');return;}
    state.scouting.push({name,position:$('scout-position').value.trim(),priority:$('scout-priority').value,notes:$('scout-notes').value.trim()});
    writeStore('barca_scouting',state.scouting);$('scout-name').value='';$('scout-position').value='';$('scout-notes').value='';renderScouting();toast('Scouting report saved locally.');
  }
  function deleteSaved(type,index) {
    const list=type==='watch'?state.watchlist:state.scouting;list.splice(Number(index),1);
    writeStore(type==='watch'?'barca_watchlist':'barca_scouting',list);type==='watch'?renderWatchlist():renderScouting();
  }

  async function loadNews(showToast = false) {
    if (state.newsLoading) return;
    state.newsLoading = true;
    $('news-grid').innerHTML='<div class="empty-state">Loading latest Barça stories…</div>';
    try {
      const body=await api('news');state.news=body.data||[];state.newsLoaded=true;
      $('news-grid').innerHTML=state.news.length?state.news.map(a=>`<article class="news-card"><div class="news-source">${safe(a.source || 'ESPN')} · ${safe(a.date?localDate(a.date,{day:'2-digit',month:'short'}):'Latest')}</div><h3>${safe(a.title)}</h3><p>${safe(a.summary || 'Open the story for the full report.')}</p><a href="${safe(a.url)}" target="_blank" rel="noopener noreferrer">Read story ↗</a></article>`).join(''):'<div class="empty-state">No stories were returned. Try loading again later.</div>';
      if(showToast)toast(`${state.news.length} stories loaded.`);
    } catch(error) {$('news-grid').innerHTML=`<div class="empty-state">${safe(error.message)}</div>`;}
    finally { state.newsLoading = false; }
  }
  function renderSeason() {
    const played=state.matches.filter(m=>m.state==='post'&&Number.isFinite(m.homeScore)&&Number.isFinite(m.awayScore));
    if(!played.length){$('season-bars').textContent='Completed match data will appear here when the feed provides results.';return;}
    let wins=0,draws=0,losses=0,gf=0,ga=0,clean=0;
    for(const m of played){const [forGoals,against]=barcaScore(m);if(!Number.isFinite(forGoals)||!Number.isFinite(against))continue;gf+=forGoals;ga+=against;if(forGoals>against)wins++;else if(forGoals===against)draws++;else losses++;if(against===0)clean++;}
    $('season-stats').innerHTML=[['PLAYED',played.length],['WINS',wins],['GOALS FOR',gf],['CLEAN SHEETS',clean]].map(([l,v])=>`<article class="stat-card"><div class="stat-label">${l}</div><div class="stat-number">${v}</div></article>`).join('');
    const max=Math.max(gf,ga,1);$('season-bars').classList.remove('empty-state');$('season-bars').innerHTML=`<div class="season-total"><b>${wins}W</b> · ${draws}D · ${losses}L</div><div class="season-bar-row"><span>Goals scored</span><div class="season-track"><i style="width:${gf/max*100}%"></i></div><b>${gf}</b></div><div class="season-bar-row"><span>Goals conceded</span><div class="season-track against"><i style="width:${ga/max*100}%"></i></div><b>${ga}</b></div><p class="muted tiny">Calculated from completed Barça matches currently loaded across competitions.</p>`;
  }

  function detectGoals(rows) {
    for(const m of rows||[]){
      const prior=state.lastScores.get(String(m.id));
      const now=barcaScore(m);
      if(prior && Number.isFinite(now[0]) && Number.isFinite(prior[0]) && now[0]>prior[0]) notifyGoal(m,now[0]-prior[0]);
      state.lastScores.set(String(m.id),now);
    }
  }
  function notifyGoal(match,count=1) {
    const message=`${match.home} ${match.homeScore}–${match.awayScore} ${match.away}`;
    toast(`GOAL UPDATE · ${message}`);
    if(state.notifEnabled && 'Notification' in window && Notification.permission==='granted') new Notification('Barça score update',{body:message,icon:'icon.svg',tag:`barca-goal-${match.id}-${match.homeScore}-${match.awayScore}`});
  }
  async function enableNotifications() {
    if(!('Notification' in window)){toast('This browser does not support desktop notifications.');return;}
    const permission=await Notification.requestPermission();state.notifEnabled=permission==='granted';toast(state.notifEnabled?'Goal notifications enabled.':'Notifications were not enabled.');
  }
  function renderMiniScore() {
    const live=state.matches.find(m=>m.state==='in');const upcoming=state.matches.filter(m=>m.state==='pre').sort((a,b)=>new Date(a.date)-new Date(b.date))[0];
    $('mini-score-content').innerHTML=live?`<b>${safe(live.home)}</b> ${live.homeScore??'—'} – ${live.awayScore??'—'} <b>${safe(live.away)}</b><br><span class="live-tag">● ${safe(live.clock||'LIVE')}</span>`:upcoming?`<b>${safe(upcoming.home)}</b> vs <b>${safe(upcoming.away)}</b><br><span class="muted tiny">${safe(relativeKickoff(upcoming.date))}</span>`:'No live or upcoming match found';
  }
  function applyTheme(theme) { if(!['blaugrana','midnight','light'].includes(theme))theme='blaugrana';state.theme=theme;document.body.dataset.theme=theme;$('theme-select').value=theme;writeStore('barca_theme',theme); }

  let installPrompt = null;
  function bindEvents() {
    document.querySelectorAll('.nav-item').forEach(el=>el.addEventListener('click',()=>navigate(el.dataset.page)));
    document.querySelectorAll('[data-goto]').forEach(el=>el.addEventListener('click',()=>navigate(el.dataset.goto)));
    $('mobile-menu').addEventListener('click',()=>$('sidebar').classList.toggle('open'));
    $('theme-select').addEventListener('change',e=>applyTheme(e.target.value));
    $('auto-toggle').addEventListener('click',()=>{state.auto=!state.auto;writeStore('barca_auto',state.auto);$('auto-toggle').textContent=state.auto?'AUTO: ON':'AUTO: OFF';$('auto-toggle').setAttribute('aria-pressed',String(state.auto));toast(state.auto?'Automatic score refresh enabled.':'Automatic score refresh paused.');});
    $('refresh-button').addEventListener('click',()=>refreshScores(true));
    $('matches-refresh').addEventListener('click',()=>loadSchedule(true));
    $('match-filter').addEventListener('change',renderMatches);
    $('matches-list').addEventListener('click',e=>{const card=e.target.closest('[data-match-card]');if(card){const m=state.matches.find(x=>String(x.id)===card.dataset.matchCard);if(m){navigate('matchcentre');$('match-picker').value=m.id;loadMatchDetail(m.id);}}});
    $('matches-list').addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches('[data-match-card]')){e.preventDefault();e.target.click();}});
    $('match-picker').addEventListener('change',e=>{if(e.target.value)loadMatchDetail(e.target.value);else $('match-detail').innerHTML='<div class="empty-state">Choose a match to view its timeline and details.</div>';});
    $('competition-select').addEventListener('change',loadStandings);
    $('squad-load').addEventListener('click',()=>loadSquad(true));
    $('squad-search').addEventListener('input',renderSquad);
    $('squad-grid').addEventListener('click',e=>{const card=e.target.closest('[data-player-id]');if(card)openPlayer(card.dataset.playerId);});
    $('battle-compare').addEventListener('click',comparePlayers);
    $('formation-select').addEventListener('change',renderTactics);
    $('tactics-load').addEventListener('click',()=>state.squad.length?renderTactics():loadSquad(true));
    $('trivia-start').addEventListener('click',startTrivia);
    $('trivia-box').addEventListener('click',e=>{const answer=e.target.closest('[data-trivia-answer]');if(answer)answerTrivia(answer.dataset.triviaAnswer);if(e.target.id==='trivia-again')startTrivia();});
    $('prediction-box').addEventListener('click',e=>{const b=e.target.closest('[data-prediction]');if(!b)return;const next=state.matches.filter(m=>m.state==='pre').sort((a,b)=>new Date(a.date)-new Date(b.date))[0];if(!next){$('prediction-feedback').textContent='No upcoming fixture is available to attach this prediction to.';return;}const previous=readStore('barca_prediction',null);writeStore('barca_prediction',{matchId:next.id,pick:b.dataset.prediction,createdAt:new Date().toISOString()});$('prediction-feedback').textContent=`Saved: ${b.textContent} for ${next.home} vs ${next.away}. Just for fun.`;if(previous?.matchId!==next.id)awardXP(5);else toast('Prediction updated. No repeat XP for the same fixture.');});
    $('save-matchday').addEventListener('click',saveMatchday);
    $('matchday-checklist').addEventListener('change',saveMatchday);
    $('watch-add').addEventListener('click',addWatch);$('scout-add').addEventListener('click',addScout);
    $('watchlist-items').addEventListener('click',e=>{const b=e.target.closest('[data-delete-type]');if(b)deleteSaved('watch',b.dataset.index);});
    $('scouting-list').addEventListener('click',e=>{const b=e.target.closest('[data-delete-type]');if(b)deleteSaved('scout',b.dataset.index);});
    $('news-load').addEventListener('click',()=>loadNews(true));
    $('mini-open').addEventListener('click',()=>{$('mini-score').classList.toggle('hidden');renderMiniScore();});$('mini-close').addEventListener('click',()=>$('mini-score').classList.add('hidden'));
    $('player-modal').addEventListener('click',e=>{if(e.target.id==='player-modal'||e.target.closest('[data-modal-close]')){$('player-modal').classList.add('hidden');$('player-modal').setAttribute('aria-hidden','true');}});
    $('fan-xp').addEventListener('click',updateFanStats);
    $('notify-button').addEventListener('click',enableNotifications);
    $('install-button').addEventListener('click',async()=>{if(!installPrompt){toast('Use your browser menu to install this app.');return;}installPrompt.prompt();await installPrompt.userChoice;installPrompt=null;$('install-button').classList.add('hidden');});
    $('penalty-box').addEventListener('click',e=>{const b=e.target.closest('[data-shot]');if(b)takePenalty(b.dataset.shot);if(e.target.id==='penalty-again')penaltyShootout();});
    document.addEventListener('keydown',e=>{if(e.key==='Escape'){$('player-modal').classList.add('hidden');$('sidebar').classList.remove('open');}});
  }

  async function boot() {
    applyTheme(state.theme);bindEvents();
    window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event;$('install-button').classList.remove('hidden');});
    window.addEventListener('appinstalled',()=>{$('install-button').classList.add('hidden');toast('Barça Command Centre installed.');});
    if('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('/sw.js').catch(()=>{});updateFanStats();loadMatchdayWorkspace();renderWatchlist();renderScouting();renderTactics();penaltyShootout();
    $('auto-toggle').textContent=state.auto?'AUTO: ON':'AUTO: OFF';$('auto-toggle').setAttribute('aria-pressed',String(state.auto));
    await Promise.all([loadSchedule(false), loadSquad(false)]);
    if(!state.matches.length) await refreshScores(false);
    else {renderAllMatchViews(); refreshScores(false);}
    const next=state.matches.filter(m=>m.state==='pre').sort((a,b)=>new Date(a.date)-new Date(b.date))[0];
    if(next) $('prediction-feedback').textContent=`Next fixture: ${next.home} vs ${next.away} · ${localDate(next.date)} ${localTime(next.date)}`;
    // Free public feed only. Poll every minute during a live game, and less often otherwise.
    let lastScorePoll=Date.now(), lastSchedulePoll=Date.now();
    setInterval(()=>{if(!state.auto||document.hidden)return;const now=Date.now();const live=state.matches.some(m=>m.state==='in');const scoreInterval=live?60_000:5*60_000;if(now-lastScorePoll>=scoreInterval){lastScorePoll=now;refreshScores(false);}if(now-lastSchedulePoll>=15*60_000){lastSchedulePoll=now;loadSchedule(false);}},15000);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden&&state.auto&&Date.now()-lastScorePoll>45_000){lastScorePoll=Date.now();refreshScores(false);}});
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',boot); else boot();
})();
