#!/usr/bin/env python3
"""Local ESPN data bridge for Barca Command Centre. Uses only Python's standard library."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.request import Request, urlopen
from urllib.parse import urlparse, parse_qs
from urllib.error import URLError, HTTPError
from datetime import datetime, timezone, timedelta
import json, time, re

HOST, PORT = "127.0.0.1", 8765
ESPN = "https://site.api.espn.com/apis/site/v2/sports/soccer"
WEB = "https://site.web.api.espn.com/apis/site/v2/sports/soccer"
TEAM_ID = "83"
LEAGUES = {"esp.1": "LaLiga", "uefa.champions": "UEFA Champions League",
           "esp.copa_del_rey": "Copa del Rey", "esp.super_cup": "Supercopa de España"}
CACHE = {}

def fetch_json(url, ttl=90):
    now = time.time()
    if url in CACHE and now - CACHE[url][0] < ttl:
        return CACHE[url][1]
    req = Request(url, headers={"User-Agent": "BarcaCommandCentre/1.0", "Accept": "application/json"})
    with urlopen(req, timeout=14) as response:
        data = json.loads(response.read().decode("utf-8"))
    CACHE[url] = (now, data)
    return data

def walk(value):
    if isinstance(value, dict):
        yield value
        for child in value.values():
            yield from walk(child)
    elif isinstance(value, list):
        for child in value:
            yield from walk(child)

def events_from(data):
    if isinstance(data.get("events"), list):
        return data["events"]
    for obj in walk(data):
        if isinstance(obj.get("events"), list) and obj["events"]:
            return obj["events"]
    return []

def comp_for(event, fallback=""):
    text = json.dumps([event.get("name"), event.get("league"), event.get("season"),
                       (event.get("competitions") or [{}])[0].get("name"), fallback]).lower()
    if "champions league" in text or "uefa.champions" in text: code = "uefa.champions"
    elif "copa del rey" in text or "esp.copa_del_rey" in text: code = "esp.copa_del_rey"
    elif "supercopa" in text or "super cup" in text or "esp.super_cup" in text: code = "esp.super_cup"
    elif "laliga" in text or "la liga" in text or "esp.1" in text or fallback == "esp.1": code = "esp.1"
    else: code = fallback if fallback in LEAGUES else ""
    return {"name": LEAGUES[code], "code": code} if code else None

def score_value(team):
    raw = team.get("score")
    try:
        if raw is not None: return int(float(raw))
    except (ValueError, TypeError): pass
    if isinstance(raw, dict):
        for key in ("value", "displayValue", "summary", "score"):
            try: return int(float(raw.get(key)))
            except (ValueError, TypeError): pass
    lines = team.get("linescores") or []
    if lines:
        try: return sum(int(float(x.get("value", x.get("displayValue")))) for x in lines)
        except (ValueError, TypeError): pass
    return None

def normalize(event, fallback=""):
    comp = (event.get("competitions") or [{}])[0]
    competitors = comp.get("competitors") or event.get("competitors") or []
    if len(competitors) < 2: return None
    home = next((x for x in competitors if x.get("homeAway") == "home"), competitors[0])
    away = next((x for x in competitors if x.get("homeAway") == "away"), competitors[1])
    def team_name(x):
        t = x.get("team") or {}
        return t.get("displayName") or t.get("name") or t.get("shortDisplayName") or "Unknown"
    hn, an = team_name(home), team_name(away)
    if not re.search(r"barcelona|barça|barca", hn + " " + an, re.I): return None
    competition = comp_for(event, fallback)
    if not competition: return None
    status = comp.get("status") or event.get("status") or {}
    st = status.get("type") or {}
    raw = str(st.get("state") or st.get("name") or "").lower()
    if raw in ("in", "in_progress", "status_in_progress", "status_halftime", "halftime") or "in_progress" in raw or "halftime" in raw: state = "in"
    elif raw in ("post", "completed", "status_full_time", "status_final", "final") or "full_time" in raw or st.get("completed"): state = "post"
    else: state = "pre"
    date = event.get("date") or comp.get("date")
    if not date: return None
    return {"id": str(event.get("id") or comp.get("id") or date + hn + an),
            "competition": competition["name"], "league": competition["code"], "date": date,
            "state": state, "status": st.get("shortDetail") or st.get("detail") or status.get("displayClock") or state,
            "clock": status.get("displayClock") or "", "home": hn, "away": an,
            "homeScore": score_value(home), "awayScore": score_value(away),
            "venue": (comp.get("venue") or {}).get("fullName", ""), "source": "ESPN public feed"}

def schedule():
    base = f"{ESPN}/all/teams/{TEAM_ID}/schedule"
    rows = []
    for url in (base, base + "?fixture=true"):
        try:
            rows.extend(x for x in (normalize(e) for e in events_from(fetch_json(url))) if x)
        except Exception:
            pass
    unique = {}
    for row in rows:
        key = (row["date"][:10], row["home"].lower(), row["away"].lower())
        old = unique.get(key)
        if old is None or (row["homeScore"] is not None and row["awayScore"] is not None):
            unique[key] = row
    if not unique: raise RuntimeError("ESPN returned no Barça fixtures. Try again later.")
    return sorted(unique.values(), key=lambda x: x["date"])

def scores():
    rows = schedule()
    now = datetime.now(timezone.utc)
    start, end = now - timedelta(days=35), now + timedelta(days=60)
    out = []
    for row in rows:
        try:
            dt = datetime.fromisoformat(row["date"].replace("Z", "+00:00"))
            if start <= dt <= end: out.append(row)
        except ValueError: out.append(row)
    return out

def standings(league):
    if league not in LEAGUES: raise ValueError("Unsupported competition")
    data = fetch_json(f"https://site.api.espn.com/apis/v2/sports/soccer/{league}/standings", 900)
    entries = []
    for obj in walk(data):
        for entry in obj.get("entries", []) if isinstance(obj.get("entries"), list) else []:
            team = entry.get("team") or {}
            stats = entry.get("stats") or []
            def stat(*aliases):
                for s in stats:
                    key = str(s.get("name") or s.get("abbreviation") or s.get("shortDisplayName") or "").lower()
                    if key in aliases: return s.get("displayValue", s.get("value", "—"))
                return "—"
            if team.get("displayName") or team.get("name"):
                entries.append({"rank": stat("rank", "position"), "team": team.get("displayName") or team.get("name"),
                    "played": stat("gamesplayed", "played", "gp"), "won": stat("wins", "w"),
                    "drawn": stat("ties", "draws", "d"), "lost": stat("losses", "l"),
                    "goalsFor": stat("pointsfor", "goalsfor", "gf"), "goalsAgainst": stat("pointsagainst", "goalsagainst", "ga"),
                    "points": stat("points", "pts")})
    if not entries: raise RuntimeError("ESPN standings are unavailable right now")
    return entries

def squad():
    urls = [f"{ESPN}/esp.1/teams/{TEAM_ID}/roster?limit=500", f"{ESPN}/esp.1/teams/{TEAM_ID}?enable=roster"]
    for url in urls:
        try:
            data = fetch_json(url, 600)
            players, seen = [], set()
            for obj in walk(data):
                pid = obj.get("id")
                name = obj.get("fullName") or obj.get("displayName") or obj.get("name")
                if not pid or not name or str(pid) in seen: continue
                pos = obj.get("position") or "Player"
                if isinstance(pos, dict): pos = pos.get("displayName") or pos.get("name") or "Player"
                players.append({"id": str(pid), "name": name, "position": pos,
                    "jersey": obj.get("jersey") or obj.get("jerseyNumber") or "",
                    "age": obj.get("age"), "height": obj.get("height"),
                    "headshot": (obj.get("headshot") or {}).get("href", "") if isinstance(obj.get("headshot"), dict) else obj.get("headshot", ""),
                    "nationality": obj.get("citizenship") or ""})
                seen.add(str(pid))
            if players: return sorted(players, key=lambda x: x["name"])
        except Exception: pass
    raise RuntimeError("ESPN roster feed is unavailable right now")

def get_data(q):
    kind = q.get("type", ["scores"])[0]
    if kind == "scores": data = scores()
    elif kind == "schedule": data = schedule()
    elif kind == "standings": data = standings(q.get("league", ["esp.1"])[0])
    elif kind == "squad": data = squad()
    elif kind == "player":
        pid = q.get("id", [""])[0]
        if not pid.isdigit(): raise ValueError("Invalid player id")
        data = fetch_json(f"https://site.web.api.espn.com/apis/common/v3/sports/soccer/esp.1/athletes/{pid}", 600)
    elif kind == "news":
        raw = fetch_json(f"{ESPN}/esp.1/news?limit=30&team={TEAM_ID}", 300)
        data = [{"title": a.get("headline") or a.get("title") or "Barça story",
                 "summary": a.get("description") or a.get("summary") or "",
                 "date": a.get("published") or a.get("lastModified") or "",
                 "source": a.get("source") or "ESPN",
                 "url": ((a.get("links") or {}).get("web") or {}).get("href", "")}
                for a in raw.get("articles", []) if a.get("links")]
        data = [a for a in data if a["url"]][:24]
    elif kind == "match":
        mid, league = q.get("id", [""])[0], q.get("league", ["esp.1"])[0]
        if not re.fullmatch(r"[\w.-]{1,40}", mid) or league not in LEAGUES: raise ValueError("Invalid match request")
        data = fetch_json(f"{ESPN}/{league}/summary?event={mid}", 25)
    else: raise ValueError("Unknown data request")
    return {"ok": True, "type": kind, "data": data, "source": "ESPN public feed",
            "updatedAt": datetime.now(timezone.utc).isoformat()}

class Handler(BaseHTTPRequestHandler):
    def send_json(self, body, status=200):
        raw = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Accept, Content-Type")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)
    def do_OPTIONS(self): self.send_json({"ok": True})
    def do_GET(self):
        q = parse_qs(urlparse(self.path).query)
        if q.get("type", [""])[0] == "health":
            self.send_json({"ok": True, "message": "Barça local Python API is running"})
            return
        try: self.send_json(get_data(q))
        except Exception as exc:
            self.send_json({"ok": False, "error": str(exc), "source": "ESPN public feed"}, 502)
    def log_message(self, fmt, *args): print("[Barça API] " + (fmt % args))

if __name__ == "__main__":
    print(f"Barça football API running at http://{HOST}:{PORT}/")
    print("Keep this window open while using the website. Press Ctrl+C to stop.")
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
