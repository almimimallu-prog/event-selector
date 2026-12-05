"""Eventbrite via l'API oficial (v3) amb un token personal (EVENTBRITE_TOKEN).

El web d'Eventbrite prohibeix la lectura automàtica (robots.txt i condicions d'ús), però l'API oficial
és la via permesa. No té cerca per zona (la van retirar el 2020): se segueixen organitzadors concrets.
  - Organitzador: https://www.eventbrite.es/o/nom-de-lorganitzador-12345678901
  - Esdeveniment: https://www.eventbrite.es/e/titol-123456789012  (se'n dedueix l'organitzador)
"""

import re
from datetime import date, datetime

import httpx

from ..categories import classify
from ..geo import DEFAULT_ZONES, in_zones, locate_municipality
from ..models import Category, SourceEvent
from .common import at, end_of, last_day, occurrence_days

API = "https://www.eventbriteapi.com/v3"
MAX_PAGES = 10


class EventbriteError(Exception):
    pass


def parse_url(url: str) -> tuple[str, str] | None:
    """('organizer' | 'event', id) a partir d'un enllaç d'Eventbrite."""
    m = re.search(r"eventbrite\.[a-z.]+/(o|e)/[^?#]*?-?(\d{6,})/?(?:[?#].*)?$", url)
    if not m:
        return None
    return ("organizer" if m[1] == "o" else "event", m[2])


def _get(client: httpx.Client, token: str, path: str, **params) -> dict:
    response = client.get(f"{API}{path}", params=params, headers={"Authorization": f"Bearer {token}"}, timeout=60)
    if response.status_code in (401, 403):
        raise EventbriteError(f"Eventbrite {response.status_code}: token invàlid o sense permís ({path})")
    if response.status_code == 404:
        raise EventbriteError(f"Eventbrite 404: no existeix o no és públic ({path})")
    response.raise_for_status()
    return response.json()


def fetch_event(client: httpx.Client, token: str, event_id: str) -> dict:
    return _get(client, token, f"/events/{event_id}/", expand="venue,category")


def resolve_organizer(client: httpx.Client, token: str, url: str) -> tuple[str, str, str]:
    """(id, nom, pàgina) de l'organitzador d'un enllaç d'organitzador o d'esdeveniment."""
    parsed = parse_url(url)
    if not parsed:
        raise EventbriteError("No és un enllaç d'Eventbrite reconegut (/o/… d'organitzador o /e/… d'esdeveniment)")
    kind, ident = parsed
    event_title = None
    if kind == "event":
        event = fetch_event(client, token, ident)
        ident = event.get("organizer_id")
        if not ident:
            raise EventbriteError("Aquest esdeveniment no indica organitzador")
        event_title = event["name"]["text"].strip()
    organizer = _get(client, token, f"/organizers/{ident}/")
    # Alguns organitzadors no tenen nom al perfil: es fa servir el títol de l'esdeveniment per reconèixer-lo.
    name = organizer.get("name") or (f"organitzador de «{event_title}»" if event_title else f"organitzador {ident}")
    return ident, name, organizer.get("url") or f"https://www.eventbrite.com/o/{ident}"


def fetch_organizer(client: httpx.Client, token: str, organizer_id: str) -> list[dict]:
    events = []
    for page in range(1, MAX_PAGES + 1):
        # Aquesta via no admet order_by (dona 502), page_size ni time_filter (400): s'ordena i es filtra després.
        params = {"status": "live", "expand": "venue,category", "page": page}
        data = _get(client, token, f"/organizers/{organizer_id}/events/", **params)
        events += data.get("events", [])
        pagination = data.get("pagination") or {}
        if not pagination.get("has_more_items") or page >= int(pagination.get("page_count") or 1):
            break
    return events


def parse_events(raw: list[dict], today: date, until: date, default_category: Category | None,
                 zones=DEFAULT_ZONES) -> list[SourceEvent]:
    out = []
    for e in raw:
        if e.get("online_event") or e.get("status") in ("canceled", "draft"):
            continue
        venue = e.get("venue") or {}
        address = venue.get("address") or {}
        city = address.get("city")
        lat, lon = address.get("latitude") or venue.get("latitude"), address.get("longitude") or venue.get("longitude")
        if (lat is None or lon is None) and (place := locate_municipality(city)):
            city, lat, lon = place
        if lat is None or not in_zones(float(lat), float(lon), zones):
            continue
        title = ((e.get("name") or {}).get("text") or "").strip()
        if not title or not (e.get("start") or {}).get("local"):
            continue
        start = datetime.fromisoformat(e["start"]["local"])
        end = datetime.fromisoformat(e["end"]["local"]) if (e.get("end") or {}).get("local") else start
        category_name = (e.get("category") or {}).get("name") or ""
        common = dict(
            source="eventbrite", title=title, venue_name=venue.get("name"),
            address=address.get("localized_address_display") or address.get("address_1"), city=city,
            lat=float(lat), lon=float(lon), is_free=e.get("is_free"), price_min=0.0 if e.get("is_free") else None,
            url=e.get("url"), registration_url=e.get("url"),
            image_url=((e.get("logo") or {}).get("original") or {}).get("url") or (e.get("logo") or {}).get("url"),
            category=classify(title, category_name, default=default_category) or "cultura",
            tags=[category_name.lower()] if category_name else [],
            description=((e.get("description") or {}).get("text") or e.get("summary") or "")[:2000] or None,
            summary_ca=None,
        )
        days = occurrence_days(start.date(), last_day(start, end), today, until)
        for day, long_running in days:
            out.append(SourceEvent(
                **common,
                external_id=f"eventbrite:{e['id']}" + (f":{day.isoformat()}" if len(days) > 1 else ""),
                start=at(start.date(), None) if long_running else at(day, start.time()),
                end=end_of(end.date()) if long_running else (at(day, end.time()) if end.date() == start.date() else None),
                all_day=long_running,
                kind="long_running" if long_running else "session",
                series_key=f"eventbrite:{e['id']}" if len(days) > 1 else None,
            ))
    return out
