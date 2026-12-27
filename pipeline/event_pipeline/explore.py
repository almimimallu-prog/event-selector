"""Exploració automàtica per a «Descobrir»: estira els enllaços de les fonts que ja se segueixen, mira els webs nous i
desa els que tenen actes futurs. També en busca amb unes quantes cerques a l'atzar (search.py). A partir d'un web bo també es miren els seus enllaços, fins a MAX_DEPTH salts.

No afegeix res al calendari: les troballes esperen a la taula discoveries fins que l'usuari en segueix el web o en marca
un acte. S'executa al final del pipeline, perquè la quota de Gemini sigui primer per a les fonts seguides.

Prova sense desar res:  python -m event_pipeline.explore --out troballes.json [--visits 30] [--llm 10]
"""

import argparse
import hashlib
import json
import random
import re
import threading
import time
from collections import Counter
from collections.abc import Callable, Iterable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import datetime, timedelta

import httpx

from . import crawl, search
from .adapters import instagram, jsonld, tribe
from .clean import html_to_text, json_ld_events
from .config import TIMEZONE
from .extract import SourceContext, extract
from .gemini import QuotaExceeded
from .geo import DEFAULT_ZONES, Zone, _municipalities, haversine_km, in_zones
from .sources import item_from_extracted, item_from_source_event
from .topics import main_topic, topic_of

MAX_VISITS = 30          # webs per execució
MAX_LLM = 12             # crides a Gemini per execució
MAX_SECONDS = 12 * 60    # el pipeline té 60 minuts en total
WORKERS = 6              # webs diferents que es llegeixen alhora (de cada un, una pàgina rere l'altra)
MAX_NEW = 150            # webs nous a la cua per execució
MAX_DEPTH = 3
SEARCH_SHARE = 1 / 3     # part de les visites reservada als webs que venen de cerques
MAX_PER_SEARCH = 5       # webs nous de cada cerca
RANDOM_SHARE = 1 / 3     # part de les visites que es trien a l'atzar, no per nombre d'enllaços
SEED_PAGES = 8           # pàgines de fonts seguides que es repassen cada dia (van rotant)
PROFILE_LOOKUPS = 8      # perfils d'Instagram seguits dels quals es busca el web
CAPTION_DAYS = 45
HORIZON_DAYS = 120
SAMPLE_EVENTS = 12       # actes que es desen de cada web
MAX_VIA = 3
REVISIT_DAYS = {"found": 7, "empty": 45, "skipped": 90}
RETRY_DAYS = 2           # Gemini saturat o web que no respon: no és culpa del contingut
MAX_ONGOING_DAYS = 180   # el que fa més que dura és un equipament permanent, no un pla nou
MIN_CONFIDENCE = 0.6
LLM_CHARS = 15_000
MIN_TEXT_CHARS = 200

# Prou gran per abastar tot Catalunya; el tall fi el fa in_catalonia.
_WIDE = (Zone("Catalunya", 41.8, 1.6, 200),)
_NEAR_MUNICIPALITY_KM = 8
# Fora de les zones, només el que pot valer el viatge.
_WORTH_THE_TRIP = re.compile(r"festival|\bfira\b|\bfires\b|festa major|carnaval|aplec|temps de flors|trobada nacional", re.I)
_DATE = re.compile(r"\b\d{1,2}/[01]\d\b|\b\d{1,2}[/.-]\d{1,2}[/.-]20\d\d\b|\b\d{1,2}\s+(?:de\s+|d['’])?(?:gen|feb|mar|abr|mai|jun|jul|ag|"
                   r"se[tp]|oct|nov|des|dic|ene)[a-zç]*", re.I)
MIN_DATES = 2
# Trossos del <title> que no són el nom del lloc.
_GENERIC_TITLE = re.compile(r"^(inici|inicio|home|portada|benvinguts?.*|agenda|programaci[oó]n?|schedule of events)$", re.I)

ExtractFn = Callable[[str, SourceContext], list]  # text de la pàgina → ExtractedEvent


class LlmBudget(Exception):
    """Ja no queden crides a Gemini per a l'exploració d'avui: el web es torna a provar un altre dia."""


@dataclass
class Site:
    url: str
    adapter: str
    title: str
    description: str | None
    events: list[dict]
    outlinks: list[str] = field(default_factory=list)


@dataclass
class Known:
    """El que ja hi ha a l'app: webs seguits i actes (títol normalitzat, dia)."""
    hosts: set[str]
    events: set[tuple[str, str]]


# ─── Lectura d'un web ───────────────────────────────────────────────────────

def _norm(text: str) -> str:
    return re.sub(r"\W+", " ", text.lower()).strip()


def in_catalonia(lat: float | None, lon: float | None) -> bool:
    if lat is None or lon is None:
        return False
    return any(haversine_km(lat, lon, mlat, mlon) <= _NEAR_MUNICIPALITY_KM for _, mlat, mlon in _municipalities().values())


def _meta(page: str, name: str) -> str | None:
    tag = re.search(rf"<meta\b[^>]*(?:property|name)=[\"']{re.escape(name)}[\"'][^>]*>", page, re.I)
    content = re.search(r"content=\"([^\"]*)\"|content='([^']*)'", tag[0], re.I) if tag else None
    return _plain(content[1] or content[2] or "") if content else None


def _plain(text: str) -> str:
    import html
    return re.sub(r"\s+", " ", html.unescape(html.unescape(text))).strip()


def _title(page: str, host: str) -> str:
    title = re.search(r"<title[^>]*>(.*?)</title>", page, re.I | re.S)
    name = _meta(page, "og:site_name") or (_plain(title[1]) if title else "")
    parts = [p for p in re.split(r"\s+[|–—-]\s+", name) if p and not _GENERIC_TITLE.match(p)]
    return " - ".join(parts)[:80] or host


def _event(item: dict, zones) -> dict | None:
    """Element d'un adaptador o de Gemini → acte de «Descobrir»; None si no se sap on és o no val la pena."""
    lat, lon = item.get("lat"), item.get("lon")
    if item.get("status") != "published" or item.get("confidence", 1) < MIN_CONFIDENCE or not in_catalonia(lat, lon):
        return None
    far = not in_zones(lat, lon, zones)
    tags = item.get("tags") or []
    if far and not _WORTH_THE_TRIP.search(" ".join([item["title"], *tags])):
        return None
    return {
        "key": hashlib.sha256(f"{_norm(item['title'])}|{item['start'][:10]}".encode()).hexdigest()[:12],
        "title": item["title"], "start_at": item["start"], "end_at": item.get("end"), "all_day": item["all_day"],
        "kind": item["kind"], "category": item["category"], "far": far,
        "topic": topic_of(item["title"], item["category"], item.get("summary_ca"), *tags),
        "venue_name": item.get("venue_name"), "city": item.get("city"), "lat": lat, "lon": lon,
        "price_text": item.get("price_text"), "summary_ca": item.get("summary_ca"),
        "url": item["url"] if crawl.host_of(item.get("url") or "") else None,
    }


def _upcoming(items: Iterable[dict], zones, known: Known, now: datetime) -> tuple[list[dict], int]:
    """(actes futurs i nous per data, sense repetir sessions; quants n'hi havia que l'app ja té)."""
    today, repeated, by_title = now.date().isoformat(), 0, {}
    oldest = (now.date() - timedelta(days=MAX_ONGOING_DAYS)).isoformat()
    for event in sorted(filter(None, (_event(i, zones) for i in items)), key=lambda e: e["start_at"]):
        if (event["end_at"] or event["start_at"])[:10] < today or event["start_at"][:10] < oldest:
            continue
        title = _norm(event["title"])
        if (title, event["start_at"][:10]) in known.events:
            repeated += 1
        else:
            by_title.setdefault(title, event)
    return list(by_title.values()), repeated


def _structured(page: crawl.Page, client: httpx.Client, now: datetime) -> tuple[str, list[dict]] | None:
    """Actes que el web ja publica com a dades (The Events Calendar o schema.org): sense gastar Gemini."""
    today, until = now.date(), now.date() + timedelta(days=HORIZON_DAYS)
    if "/wp-json/tribe" in page.html or "tribe-events" in page.html:
        try:
            events = tribe.parse_events(tribe.fetch(client, page.url, today, until), "explore", today, until, None, _WIDE)
            if events:
                return "tribe", [item_from_source_event(e) for e in events]
        except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError):
            pass  # el connector hi és però l'API està tancada o respon una altra cosa: es prova de llegir la pàgina
    try:
        events = jsonld.parse_events(json_ld_events(page.html), "explore", today, until, None, _WIDE)
    except (ValueError, KeyError, TypeError, AttributeError):
        return None  # dades mal escrites
    return ("jsonld", [item_from_source_event(e) for e in events]) if events else None


def _read_with_llm(page: crawl.Page, title: str, llm: ExtractFn, now: datetime) -> list[dict]:
    text = html_to_text(page.html, page.url, LLM_CHARS)
    if len(text) < MIN_TEXT_CHARS or len(set(_DATE.findall(text))) < MIN_DATES:
        return []  # cap llista de dates: no és una agenda i no val la pena gastar-hi quota
    source = {"url": page.url}
    return [i for e in llm(text, SourceContext(title, page.url)) for i in item_from_extracted(e, source, now, content=text)]


def read_site(fetcher: crawl.Fetcher, url: str, llm: ExtractFn, known: Known, zones, now: datetime) -> tuple[Site, int]:
    """Mira la portada i, si n'hi ha, la pàgina de l'agenda. Retorna el web i quants actes ja teníem."""
    home = fetcher.page(url)
    host = crawl.host_of(home.url)
    if host in known.hosts:
        raise crawl.Skip("Ja segueixes aquest web")
    if not crawl.worth_visiting(home.url):
        raise crawl.Skip("Porta a una xarxa social o a un servei, no a un web propi")
    pages, link = [home], crawl.agenda_link(home)
    if link and link.rstrip("/") != home.url.rstrip("/"):
        try:
            pages.insert(0, fetcher.page(link))
        except (crawl.Skip, httpx.HTTPError):
            pass  # l'agenda no s'obre: queda la portada
    title = _title(home.html, host)
    found = next(((page, data) for page in pages if (data := _structured(page, fetcher.client, now))), None)
    if found:
        page, (adapter, items) = found
    else:
        page, adapter = pages[0], "llm"
        items = _read_with_llm(page, title, llm, now)
    events, repeated = _upcoming(items, zones, known, now)
    description = _meta(home.html, "description") or _meta(home.html, "og:description")
    outlinks = list(dict.fromkeys(u for p in pages for u in crawl.external_links(p)))
    return Site(page.url, adapter, title, (description or "")[:300] or None, events, outlinks), repeated


# ─── Cua ────────────────────────────────────────────────────────────────────

def _all(store, table: str, **params: str) -> list[dict]:
    """PostgREST retorna com a molt 1.000 files per petició."""
    rows: list[dict] = []
    while True:
        page = store.select(table, order="id", limit="1000", offset=str(len(rows)), **params)
        rows += page
        if len(page) < 1000:
            return rows


@dataclass
class Candidates:
    """Webs trobats: {host: {"url", "via": [{name, url}], "depth"}}."""
    skip: set[str]
    found: dict[str, dict] = field(default_factory=dict)

    def add(self, urls: Iterable[str], via: str, via_url: str | None = None, depth: int = 1,
            from_event: bool = False, keep_url: bool = False) -> None:
        for url in urls:
            site = crawl.site_of(url)
            if not site or site[0] in self.skip:
                continue
            # Una cerca ja porta a la pàgina que interessa, no a la portada (tret de les botigues d'entrades).
            page = url if keep_url and crawl.host_of(url) == site[0] else site[1]
            entry = self.found.setdefault(site[0], {"url": page, "via": {}, "depth": depth, "events": set()})
            if from_event:
                entry["events"].add(via)
            entry["via"].setdefault(via, via_url)
            entry["depth"] = min(entry["depth"], depth)


def _seed_captions(store, sources: list[dict], fetcher, out: Candidates, now: datetime) -> None:
    names = {s["id"]: f"@{s['handle']}" for s in sources if s["status"] == "active" and s.get("handle")}
    since = (now - timedelta(days=CAPTION_DAYS)).isoformat()
    for row in _all(store, "raw_items", select="id,source_id,url,payload", external_id="like.post:*", fetched_at=f"gte.{since}"):
        if row.get("source_id") in names:
            urls = crawl.urls_in_text((row.get("payload") or {}).get("caption") or "")
            out.add(crawl.outgoing(fetcher, urls), names[row["source_id"]], row.get("url"))


def _seed_profiles(store, sources: list[dict], fetcher, out: Candidates, profile) -> None:
    """Web del perfil dels comptes seguits i dels proposats que semblen organitzar actes."""
    accounts = [s for s in sources if s["type"] == "instagram" and s.get("handle")]
    pending = [s for s in accounts if s["status"] == "active" and "website" not in (s.get("config") or {})]
    for source in pending[:PROFILE_LOOKUPS] if profile else []:
        website = (profile(source["handle"]) or {}).get("website")
        source["config"] = {**(source.get("config") or {}), "website": website}
        store.update("sources", {"config": source["config"]}, id=f"eq.{source['id']}")
    for source in accounts:
        config = source.get("config") or {}
        if config.get("website") and (source["status"] == "active" or (source["status"] == "proposed" and config.get("relevant"))):
            out.add(crawl.outgoing(fetcher, [config["website"]]), f"@{source['handle']}", source.get("url"))


def _seed_pages(sources: list[dict], fetcher, out: Candidates, now: datetime) -> None:
    pages = sorted((s for s in sources if s["status"] == "active" and s.get("url")
                    and (s.get("config") or {}).get("adapter") in ("llm", "jsonld", "tribe")), key=lambda s: s["id"])
    start = now.timetuple().tm_yday * SEED_PAGES % len(pages) if pages else 0
    chosen = (pages[start:] + pages[:start])[:SEED_PAGES]

    def read(source: dict) -> list[str]:
        try:
            return crawl.external_links(fetcher.page(source["url"]))
        except (crawl.Skip, httpx.HTTPError):
            return []

    with ThreadPoolExecutor(WORKERS) as pool:
        for source, urls in zip(chosen, pool.map(read, chosen)):
            out.add(crawl.outgoing(fetcher, urls), source["name"], source["url"])


def _taste(store, rows: list[dict]) -> search.Taste:
    """Què agrada i què no, per temes: plans marcats, webs seguits i «No m'interessa» de les troballes."""
    marks = store.select("discovery_marks", select="discovery_id,action", order="discovery_id", limit="1000")
    plans = store.select("user_events", select="events(title,category,tags)", state="in.(interested,going)",
                         order="event_id", limit="1000")
    topics = {r["id"]: r.get("topic") for r in rows}
    liked = Counter(topic_of(e["title"], e.get("category"), *(e.get("tags") or [])) for p in plans if (e := p.get("events")))
    liked.update(r["topic"] for r in rows if r["status"] == "followed" and r.get("topic"))
    liked.update(t for m in marks if m["action"] != "dismissed" and (t := topics.get(m["discovery_id"])))
    return search.Taste(liked, Counter(t for m in marks if m["action"] == "dismissed" and (t := topics.get(m["discovery_id"]))))


def _seed_searches(store, rows: list[dict], events: list[dict], out: Candidates, find: search.SearchFn, zones, now: datetime,
                   rng: random.Random) -> int:
    """Cerques a l'atzar. Retorna quantes se n'han fet; si Tavily falla, l'exploració continua sense."""
    cities, done = Counter((e.get("city") or "").lower() for e in events), 0
    for query in search.queries(_taste(store, rows), cities, zones, now, rng):
        try:
            urls = find(query)
        except search.SearchStopped as exc:
            print(f"· Cerques aturades: {exc}")
            break
        except (httpx.HTTPError, ValueError) as exc:
            print(f"· Cerca «{query}»: {type(exc).__name__}")
            continue
        done += 1
        fresh = {site[0]: u for u in reversed(urls) if (site := crawl.site_of(u)) and site[0] not in out.skip}
        out.add(list(reversed(fresh.values()))[:MAX_PER_SEARCH], f"{search.VIA} «{query}»", keep_url=True)
    return done


def _from_search(row: dict) -> bool:
    return any(v["name"].startswith(search.VIA) for v in row.get("found_via") or [])


def _choose(queue: list[dict], count: int, rng: random.Random) -> list[dict]:
    """Una part, de les cerques; de la resta, primer els més enllaçats i uns quants a l'atzar, perquè també surtin webs
    que gairebé ningú enllaça."""
    searched = [r for r in queue if r.get("status") == "queued" and _from_search(r)]
    lucky = rng.sample(searched, min(round(count * SEARCH_SHARE), len(searched)))
    picked, count = {r["host"] for r in lucky}, count - len(lucky)
    ordered = sorted((r for r in queue if r["host"] not in picked), key=lambda r: (-r["priority"], r["depth"], r["host"]))
    top = ordered[:count - round(count * RANDOM_SHARE)]
    rest = ordered[len(top):]
    return lucky + top + rng.sample(rest, min(count - len(top), len(rest)))


def _priority(candidate: dict) -> int:
    """Una font que l'enllaça val molt més que un acte: el que surt a molts actes ja arriba al calendari."""
    from_events = len(candidate["events"])
    return 2 * (len(candidate["via"]) - from_events) + min(from_events, 2)


def _new_rows(candidates: Candidates, now: datetime) -> list[dict]:
    ranked = sorted(candidates.found.items(), key=lambda kv: (-_priority(kv[1]), kv[1]["depth"], kv[0]))
    return [{"host": host, "url": c["url"], "status": "queued", "depth": c["depth"], "priority": _priority(c),
             "found_via": [{"name": n, "url": u} for n, u in list(c["via"].items())[:MAX_VIA]],
             "next_visit_at": now.isoformat()} for host, c in ranked[:MAX_NEW]]


def score(events: list[dict], priority: int) -> float:
    """Com de prometedor és un web: actes a prop, varietat de temes i quants llocs hi enllacen."""
    near = sum(not e["far"] for e in events)
    return min(near, 10) * 2 + min(len(events) - near, 5) + min(priority, 8) * 2 + min(len({e["topic"] for e in events}), 3) * 2


def _result(row: dict, site: Site, repeated: int, now: datetime) -> dict:
    status = "found" if site.events else "empty"
    note = None if site.events else ("Els seus actes ja surten a l'app" if repeated else "Sense actes futurs amb data i lloc")
    cities = [e["city"] for e in site.events if e["city"]]
    return {
        "status": status, "url": site.url, "adapter": site.adapter, "title": site.title, "description": site.description,
        "topic": main_topic([e["topic"] for e in site.events]), "city": max(set(cities), key=cities.count) if cities else None,
        "events": site.events[:SAMPLE_EVENTS], "events_count": len(site.events), "note": note,
        "score": score(site.events, row["priority"]), "checked_at": now.isoformat(),
        "found_at": row.get("found_at") or (now.isoformat() if site.events else None),
        "next_visit_at": (now + timedelta(days=REVISIT_DAYS[status])).isoformat(),
    }


def _skipped(exc: Exception, now: datetime) -> dict:
    permanent = isinstance(exc, crawl.Skip)
    note = str(exc) if permanent else f"No s'ha pogut llegir ({type(exc).__name__})"
    return {"status": "skipped", "note": note[:300], "checked_at": now.isoformat(),
            "next_visit_at": (now + timedelta(days=REVISIT_DAYS["skipped"] if permanent else RETRY_DAYS)).isoformat()}


def _read_all(rows: list[dict], fetcher, llm: ExtractFn, known: Known, zones, now: datetime, deadline: float):
    """[(fila, web o None, canvis per desar)]. Els que no toquen avui (temps o quota esgotats) no hi surten."""
    def read(row: dict) -> tuple[dict, Site | None, dict] | None:
        if time.monotonic() > deadline:
            return None
        try:
            site, repeated = read_site(fetcher, row["url"], llm, known, zones, now)
        except LlmBudget:
            return None  # es queda a la cua; els que tenen dades estructurades encara es poden mirar
        except Exception as exc:  # un web estrany no ha de fer perdre la feina dels altres
            return row, None, _skipped(exc, now)
        return row, site, _result(row, site, repeated, now)

    with ThreadPoolExecutor(WORKERS) as pool:
        return [done for done in pool.map(read, rows) if done]


def load_known(store, now: datetime) -> tuple[Known, list[dict], list[dict]]:
    """(el que ja hi ha a l'app, fonts, esdeveniments futurs)."""
    sources = _all(store, "sources", select="id,name,type,url,handle,status,config")
    events = _all(store, "events", select="id,title,start_at,url,registration_url,city", start_at=f"gte.{now.isoformat()}")
    days = {(_norm(e["title"]), datetime.fromisoformat(e["start_at"]).astimezone(TIMEZONE).date().isoformat()) for e in events}
    hosts = {h for s in sources if s["type"] != "instagram" and (h := crawl.host_of(s.get("url") or ""))}
    return Known(hosts, days), sources, events


def run(store, client: httpx.Client, llm: ExtractFn, now: datetime, zones=DEFAULT_ZONES, profile=None,
        max_visits: int = MAX_VISITS, rng: random.Random | None = None, tavily_key: str | None = None) -> dict[str, int]:
    """Afegeix webs a la cua i en visita uns quants. Retorna {"queued", "visited", "found", "searches"}."""
    rng = rng or random.Random()
    deadline = time.monotonic() + MAX_SECONDS
    rows = _all(store, "discoveries", select="id,host,url,status,depth,priority,found_at,next_visit_at,topic,found_via")
    known, sources, events = load_known(store, now)
    fetcher = crawl.Fetcher(client)
    candidates = Candidates(known.hosts | {r["host"] for r in rows})
    _seed_captions(store, sources, fetcher, candidates, now)
    _seed_profiles(store, sources, fetcher, candidates, profile)
    _seed_pages(sources, fetcher, candidates, now)
    for event in events:
        candidates.add([u for u in (event["url"], event["registration_url"]) if u], f"l'acte «{event['title'][:60]}»", event["url"],
                       from_event=True)
    searches = 0
    if tavily_key:
        find = search.tavily(client, tavily_key, sorted(known.hosts))
        searches = _seed_searches(store, rows, events, candidates, find, zones, now, rng)
    new = _new_rows(candidates, now)
    if new:
        rows += store.insert("discoveries", new)

    due = [r for r in rows if r["status"] in ("queued", "found", "empty", "skipped") and r["host"] not in known.hosts
           and datetime.fromisoformat(r["next_visit_at"]) <= now]
    totals, outlinks = {"queued": len(new), "visited": 0, "found": 0, "searches": searches}, Candidates(candidates.skip | {r["host"] for r in rows})
    chosen = _choose(due, max_visits, rng)
    for row, site, values in _read_all(chosen, fetcher, llm, known, zones, now, deadline):
        store.update("discoveries", values, id=f"eq.{row['id']}")
        totals["visited"] += 1
        if site and site.events:
            totals["found"] += 1
            if row["depth"] < MAX_DEPTH:
                outlinks.add(crawl.outgoing(fetcher, site.outlinks), site.title, site.url, row["depth"] + 1)
    if more := _new_rows(outlinks, now):
        store.insert("discoveries", more)
        totals["queued"] += len(more)
    return totals


def gemini_reader(client: httpx.Client, api_key: str, now: datetime, record: Callable, limit: int = MAX_LLM) -> ExtractFn:
    """Lector amb Gemini que s'atura en arribar al límit propi o a la quota del dia."""
    left, lock = limit, threading.Lock()  # es crida des de diversos fils

    def read(text: str, context: SourceContext) -> list:
        nonlocal left
        with lock:
            if left <= 0:
                raise LlmBudget
            left -= 1
        try:
            result, usage = extract(client, api_key, text, context, now)
        except QuotaExceeded as exc:
            left = 0
            raise LlmBudget from exc
        with lock:
            record(usage)
        return result.events
    return read


# ─── Prova sense desar res ──────────────────────────────────────────────────

class DryStore:
    """Llegeix de Supabase però no hi escriu mai: les troballes es queden a la memòria."""

    def __init__(self, store):
        self.store, self.rows = store, {}

    def select(self, table: str, **params: str) -> list[dict]:
        return [] if table == "discoveries" else self.store.select(table, **params)

    def insert(self, table: str, rows: list[dict], on_conflict: str | None = None) -> list[dict]:
        if table != "discoveries":
            return rows
        new = [{"id": f"prova-{len(self.rows) + i}", "found_at": None, **r} for i, r in enumerate(rows)]
        self.rows |= {r["id"]: r for r in new}
        return new

    def update(self, table: str, values: dict, **filters: str) -> None:
        if table == "discoveries":
            row = self.rows[filters["id"].removeprefix("eq.")]
            self.rows[row["id"]] = {**row, **values}


def main() -> None:
    import os

    from .config import load_settings
    from .http import make_client
    from .run import load_zones
    from .store import Store

    parser = argparse.ArgumentParser(description="Prova l'exploració sense escriure res a Supabase.")
    parser.add_argument("--out", required=True, help="fitxer JSON on desar les troballes")
    parser.add_argument("--visits", type=int, default=MAX_VISITS)
    parser.add_argument("--llm", type=int, default=MAX_LLM)
    args = parser.parse_args()
    settings, now = load_settings(), datetime.now(TIMEZONE)
    with make_client() as client:
        real = Store(client, settings.supabase_url, settings.supabase_service_role_key)
        store = DryStore(real)
        token, ig_user = os.getenv("INSTAGRAM_TOKEN"), os.getenv("INSTAGRAM_USER_ID")
        profile = (lambda h: instagram.fetch_profile(client, token, ig_user, h)) if token and ig_user else None
        reader = gemini_reader(client, settings.gemini_api_key, now, lambda usage: None, args.llm)
        totals = run(store, client, reader, now, load_zones(real), profile, args.visits, tavily_key=settings.tavily_api_key)
    with open(args.out, "w", encoding="utf-8") as out:
        json.dump(list(store.rows.values()), out, ensure_ascii=False, indent=1)
    print(totals)


if __name__ == "__main__":
    main()
