"""Cerques a l'atzar per a «Troballes» (Tavily): webs que cap font enllaça. Quatre direccions, triades per l'usuari:
temes poc vistos, temes com els que li agraden, municipis poc vistos i llocs de fora de les zones.

A Tavily només s'hi envien un tema, un lloc i un mes («teatre Manresa gener 2027»): res de l'usuari ni dels seus plans.
"""

import random
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta

import httpx

from .geo import Zone, _municipalities, in_zones

URL = "https://api.tavily.com/search"
PER_DIRECTION = 2        # 4 direccions × 2 = 8 cerques al dia, unes 250 al mes de les 1.000 gratuïtes
MAX_RESULTS = 15
MAX_EXCLUDED = 150       # límit de Tavily
AHEAD_DAYS = 45
VIA = "la cerca"         # com comença el «found_via» del que surt d'una cerca

# «No m'interessa» fa baixar un tema a poc a poc i mai del tot.
_PATIENCE = 4
MIN_WEIGHT = 0.2

# Diaris i guies generals: surten a totes les cerques i no són el web de qui organitza.
_PRESS = ("lavanguardia.com", "elperiodico.com", "elpais.com", "elmundo.es", "abc.es", "20minutos.es", "ara.cat", "elnacional.cat",
          "vilaweb.cat", "naciodigital.cat", "elpuntavui.cat", "3cat.cat", "ccma.cat", "timeout.com", "timeout.es", "timeout.cat",
          "regio7.cat", "diaridegirona.cat", "diaridetarragona.com", "segre.com", "facebook.com", "instagram.com", "x.com",
          "youtube.com", "tiktok.com", "tripadvisor.es", "wikipedia.org", "eventbrite.es", "meetup.com", "ticketmaster.es")

# Mateixes claus que topics.py.
TERMS = {
    "musica": ("concerts", "música en directe", "jazz", "festival de música"), "escena": ("teatre", "dansa", "circ", "monòlegs"),
    "cinema": ("cinema a la fresca", "cineclub", "cicle de cinema"), "art": ("exposicions", "visites guiades", "galeria d'art"),
    "xerrades": ("xerrades", "club de lectura", "presentació de llibre"), "tallers": ("tallers", "taller de ceràmica", "cursos d'artesania"),
    "tecnologia": ("xerrada tecnologia", "robòtica i ciència", "trobada intel·ligència artificial"),
    "natura": ("excursions guiades", "observació d'estels", "caminada popular"), "esport": ("cursa popular", "ioga", "escalada"),
    "fires": ("fira", "festa major", "mercat d'artesania"), "gastronomia": ("tast de vins", "fira gastronòmica", "taller de cuina"),
    "trobades": ("jocs de taula", "intercanvi d'idiomes", "activitats per conèixer gent"),
}
# Fora de les zones, només el que pot valer el viatge (com explore._WORTH_THE_TRIP).
_FAR_TERMS = ("festival", "fira", "festa major", "aplec", "fira medieval", "festival de música")
_MONTHS = ("gener", "febrer", "març", "abril", "maig", "juny", "juliol", "agost", "setembre", "octubre", "novembre", "desembre")
_NEIGHBOURHOODS = ("Gràcia", "Sants", "Poblenou", "Poble-sec", "Sant Andreu", "Horta", "Nou Barris", "el Clot", "el Raval", "Sarrià",
                   "Sant Antoni", "la Barceloneta", "les Corts", "el Born", "Vallcarca", "la Sagrera")

SearchFn = Callable[[str], list[str]]  # cerca → adreces trobades


class SearchStopped(Exception):
    """Clau incorrecta o quota esgotada: avui no val la pena provar més cerques."""


@dataclass(frozen=True)
class Taste:
    liked: Counter     # tema → plans marcats, webs seguits i troballes desades
    disliked: Counter  # tema → «No m'interessa»

    def weight(self, topic: str) -> float:
        """1 si no hi ha descartes; baixa a poc a poc i mai per sota de MIN_WEIGHT."""
        likes = self.liked[topic] + _PATIENCE
        return max(MIN_WEIGHT, likes / (likes + self.disliked[topic]))


def tavily(client: httpx.Client, api_key: str, exclude: list[str]) -> SearchFn:
    domains = list(dict.fromkeys([*_PRESS, *exclude]))[:MAX_EXCLUDED]

    def search(query: str) -> list[str]:
        try:
            response = client.post(URL, timeout=30, headers={"Authorization": f"Bearer {api_key}"}, json={
                "query": query, "search_depth": "basic", "max_results": MAX_RESULTS, "topic": "general", "country": "spain",
                "language": "ca", "exclude_domains": domains})
        except (httpx.LocalProtocolError, UnicodeEncodeError) as exc:
            raise SearchStopped("la clau té caràcters que no hi haurien de ser") from exc
        if response.status_code in (401, 403, 429, 432, 433):
            raise SearchStopped(f"Tavily respon {response.status_code}")
        response.raise_for_status()
        return [r["url"] for r in response.json().get("results", []) if isinstance(r.get("url"), str)]
    return search


def _pick(options: dict[str, float], rng: random.Random) -> str:
    return rng.choices(list(options), weights=list(options.values()))[0]


def _towns(zones: tuple[Zone, ...], cities: Counter) -> tuple[dict[str, float], dict[str, float]]:
    """(municipis de les zones, amb més pes els que tenen pocs actes a l'app; municipis de fora)."""
    near, far = {}, {}
    for name, lat, lon in _municipalities().values():
        if in_zones(lat, lon, zones):
            near[name] = 1 / (1 + cities[name.lower()])
        else:
            far[name] = 1.0
    if "Barcelona" in near:
        near |= {f"{n} Barcelona": 1.0 for n in _NEIGHBOURHOODS}
    return near or far, far or near


def queries(taste: Taste, cities: Counter, zones, now: datetime, rng: random.Random) -> list[str]:
    """Les cerques d'avui, sense repetir. `cities`: quants actes té ja cada municipi (en minúscules)."""
    near, far = _towns(zones, cities)
    fresh = {t: taste.weight(t) / (1 + taste.liked[t]) for t in TERMS}
    similar = {t: taste.weight(t) * taste.liked[t] for t in TERMS if taste.liked[t]} or fresh
    # Els temes, a llocs coneguts: els municipis on ja passen coses.
    known = {n: 1 + cities[n.lower()] ** 0.5 for n in near}
    out = []
    for _ in range(PER_DIRECTION):
        date = now + timedelta(days=rng.randrange(AHEAD_DAYS))
        when = f"{_MONTHS[date.month - 1]} {date.year}"
        out += [
            f"{rng.choice(TERMS[_pick(fresh, rng)])} {_pick(known, rng)} {when}",
            f"{rng.choice(TERMS[_pick(similar, rng)])} {_pick(known, rng)} {when}",
            f"agenda d'activitats {_pick(near, rng)} {when}",
            f"{rng.choice(_FAR_TERMS)} {_pick(far, rng)} {when}",
        ]
    return list(dict.fromkeys(out))
