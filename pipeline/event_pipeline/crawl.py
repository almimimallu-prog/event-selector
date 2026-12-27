"""Rastreig de webs per a «Descobrir»: quins enllaços val la pena seguir i com es baixen amb seguretat.

Els enllaços venen de pàgines que no controlem: només http(s) cap a dominis públics, respectant robots.txt, amb
límit de mida i sense seguir redireccions a cegues.
"""

import html
import re
from collections.abc import Iterable
from dataclasses import dataclass, field
from urllib.parse import urljoin, urlsplit
from urllib.robotparser import RobotFileParser

import httpx

from .http import USER_AGENT

MAX_BYTES = 3_000_000
MAX_REDIRECTS = 5
TIMEOUT = 15

# Xarxes, eines, botigues i venda d'entrades: no són el web de qui organitza. Eventbrite i Meetup prohibeixen el
# rastreig (es llegeixen per l'API o el calendari si s'afegeixen a mà); Gencat ja és una font pròpia.
_IGNORED = re.compile(
    r"(^|\.)(facebook|fb|instagram|twitter|x|youtube|youtu|tiktok|linkedin|whatsapp|wa|telegram|t|pinterest|vimeo|flickr|"
    r"spotify|soundcloud|bandcamp|apple|google|goo|gstatic|googleapis|googletagmanager|gravatar|wikipedia|wikimedia|"
    r"amazon|paypal|stripe|eventbrite|meetup|luma|lu|ticketmaster|entradium|entrapolis|koobin|codetickets|ticketea|"
    r"mailchimp|list-manage|typeform|jotform|surveymonkey|wordpress|wp|w3|schema|creativecommons|cookiebot|"
    r"cookiedatabase|cookieyes|onetrust|adobe|mozilla|microsoft|office|dropbox|wetransfer|issuu|canva|zoom|threads|bsky|"
    r"booking|airbnb|tripadvisor|gencat|renfe|tmb|strava|wikiloc|tinyurl|bit|ow|cutt|forms|shopify|join|vercel|netlify|"
    r"secutix|vivaticket|beatick|patronbase|inscripcionscc|playoffinformatica|loriun|fila12|fourvenues|oneboxtds|feverup|"
    r"notikumi|atrapalo|weezevent|dice|4tickets|clicketing|janto|gruposmedia|eventis|biospheresustainable)\.[a-z]{2,6}(\.[a-z]{2})?$", re.I)
_LINK_HUB = re.compile(r"(^|\.)(linktr\.ee|linkin\.bio|beacons\.ai|lnk\.bio|bio\.link|taplink\.cc|campsite\.bio|linkr\.bio|"
                       r"solo\.to|allmylinks\.com|msha\.ke|tap\.bio)$", re.I)
# Ja es llegeixen per dades obertes (Agenda de Barcelona i Diputació): els seus actes ja surten al calendari.
_ALREADY_READ = re.compile(r"^(guia\.barcelona\.cat|barcelonaesmoltmes\.cat)$", re.I)
# «entrades.teatre.cat» és la botiga del web que interessa, «teatre.cat»; altres subdominis no tenen agenda.
_SHOP = re.compile(r"^(entrades|entradas|tickets?|taquilla|shop|botiga|tienda|inscripcions|reserves|reservas)\.(?=[^.]+\.)", re.I)
_BACK_OFFICE = re.compile(r"^(seu|seuelectronica|media|geoportal|cataleg|apps?|intranet|correu|mail)\.", re.I)
_PUBLIC_HOST = re.compile(r"^(?=.{4,253}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+(?!local$|internal$|localhost$|test$)[a-z]{2,24}$")
_FILE = re.compile(r"\.(pdf|jpe?g|png|gif|webp|svg|zip|docx?|xlsx?|mp[34]|ics|css|js|xml|json)$", re.I)
_ANCHOR = re.compile(r"<a\b[^>]*?href=[\"']([^\"'#]+)[^\"']*[\"'][^>]*>(.*?)</a\s*>", re.S | re.I)
_TEXT_URL = re.compile(r"\b(?:https?://|www\.)[^\s<>()\"'«»]+", re.I)

# Pàgina de l'agenda dins d'un web, de més a menys clara.
_AGENDA = [(re.compile(pattern, re.I), points) for pattern, points in (
    (r"\bagenda\b", 6), (r"programaci[oó]n?\b|cartellera|cartelera", 5),
    (r"esdeveniments?|eventos?\b|\bevents?\b|calendari\b|propers actes|properes activitats", 5),
    (r"activitats|actividades|activities|què fem|\bactes\b|concerts|espectacles|excursions|sortides", 4),
)]
_NOT_AGENDA = re.compile(r"arxiu|archiv|histori|hemeroteca|pol[ií]tica|2030|privac|login|contact|lloguer|espais per", re.I)


class Skip(Exception):
    """Aquest web no es pot o no s'ha de llegir (el motiu es desa)."""


@dataclass
class Page:
    url: str
    html: str


def host_of(url: str) -> str | None:
    """Domini públic sense www., o None si no és un enllaç web normal (adreces IP, localhost, mailto…)."""
    try:
        parts = urlsplit(url)
        host = (parts.hostname or "").lower().removeprefix("www.")
        if parts.scheme not in ("http", "https") or parts.username or parts.port not in (None, 80, 443):
            return None
    except ValueError:
        return None
    return host if _PUBLIC_HOST.match(host) else None


def is_link_hub(url: str) -> bool:
    return bool(_LINK_HUB.search(host_of(url) or ""))


def worth_visiting(url: str) -> bool:
    host = host_of(url)
    return bool(host) and not (_IGNORED.search(host) or _ALREADY_READ.match(host) or _BACK_OFFICE.match(host))


def site_of(url: str) -> tuple[str, str] | None:
    """(domini, portada) del web a què porta un enllaç, o None si no val la pena visitar-lo."""
    if not worth_visiting(url):
        return None
    host = host_of(url)
    main = _SHOP.sub("", host)
    return main, f"https://{main}/" if main != host else f"https://{urlsplit(url).netloc}/"


def urls_in_text(text: str) -> list[str]:
    """Enllaços escrits al text d'una publicació («www.lloc.cat/agenda.»)."""
    found = [u.rstrip(".,;:!?…") for u in _TEXT_URL.findall(text or "")]
    return [u if u.lower().startswith("http") else f"https://{u}" for u in found]


def links(page: Page) -> list[tuple[str, str]]:
    """[(url absoluta, text)] dels enllaços d'una pàgina."""
    out = []
    for href, label in _ANCHOR.findall(page.html):
        try:
            url = urljoin(page.url, html.unescape(href.strip()))
        except ValueError:
            continue
        if host_of(url):
            out.append((url, re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", label))).strip()))
    return out


def external_links(page: Page) -> list[str]:
    """Un enllaç per cada altre web que surt a la pàgina."""
    own = host_of(page.url)
    by_host: dict[str, str] = {}
    for url, _ in links(page):
        host = host_of(url)
        if host != own and worth_visiting(url):
            by_host.setdefault(host, url)
    return list(by_host.values())


def agenda_link(page: Page) -> str | None:
    """L'enllaç del mateix web que més sembla l'agenda d'actes."""
    own, best, best_points = host_of(page.url) or "", None, 0
    for url, label in links(page):
        host, path = host_of(url) or "", urlsplit(url).path
        if not (host == own or host.endswith(f".{own}")) or _FILE.search(path) or _NOT_AGENDA.search(f"{path} {label}"):
            continue
        # Fitxes concretes («/agenda/2026/concert-x») i títols llargs: no són la llista.
        depth = len([p for p in path.split("/") if p])
        penalty = max(0, depth - 2) + (2 if len(label) > 35 else 0)
        # Només compta l'últim tros: «/concerts/alosa» és la fitxa d'un concert, no la llista.
        slug = path.rstrip("/").rsplit("/", 1)[-1].replace("-", " ").replace("_", " ").replace("@@", "")
        points = max((p + (1 if rx.search(label) else 0) for rx, p in _AGENDA if rx.search(label) or rx.search(slug)),
                     default=0) - penalty
        if points > best_points:
            best, best_points = url, points
    return best


@dataclass
class Fetcher:
    """Baixa pàgines HTML; recorda el robots.txt de cada web."""
    client: httpx.Client
    _robots: dict[str, RobotFileParser] = field(default_factory=dict)
    _hubs: dict[str, list[str]] = field(default_factory=dict)  # el mateix Linktree surt a molts posts

    def _allowed(self, url: str) -> bool:
        parts = urlsplit(url)
        origin = f"{parts.scheme}://{parts.netloc}"
        if origin not in self._robots:
            rules = RobotFileParser()
            try:
                _, status, text = self._request(f"{origin}/robots.txt", robots=True)
                rules.parse(text.splitlines() if status == 200 else [])
            except (httpx.HTTPError, Skip):
                rules.parse([])  # sense robots.txt accessible: es considera permès
            self._robots[origin] = rules
        return self._robots[origin].can_fetch(USER_AGENT, url)

    def _request(self, url: str, robots: bool = False) -> tuple[str, int, str]:
        """(url final, estat, text). Cada redirecció es torna a comprovar."""
        for _ in range(MAX_REDIRECTS):
            if not host_of(url):
                raise Skip("L'enllaç no porta a un web públic")
            with self.client.stream("GET", url, timeout=TIMEOUT, follow_redirects=False) as response:
                if response.is_redirect:
                    url = urljoin(url, response.headers["location"])
                    continue
                kind = response.headers.get("content-type", "text/html")
                if not robots and response.status_code == 200 and "html" not in kind:
                    raise Skip(f"No és una pàgina web ({kind.split(';')[0]})")
                body = bytearray()
                for chunk in response.iter_bytes():
                    body += chunk
                    if len(body) > MAX_BYTES:
                        break
                try:
                    text = bytes(body).decode(response.charset_encoding or "utf-8", errors="replace")
                except LookupError:  # joc de caràcters inventat a la capçalera
                    text = bytes(body).decode("utf-8", errors="replace")
                return url, response.status_code, text
        raise Skip("Massa redireccions")

    def page(self, url: str) -> Page:
        if not self._allowed(url):
            raise Skip("El web demana no ser llegit automàticament (robots.txt)")
        try:
            final, status, text = self._request(url)
        except httpx.ConnectError:  # alguns webs només responen amb www.
            host = host_of(url)
            if urlsplit(url).netloc != host:
                raise
            final, status, text = self._request(url.replace(host, f"www.{host}", 1))
        if status >= 400:
            raise Skip(f"La pàgina respon amb un error ({status})")
        if final != url and not self._allowed(final):
            raise Skip("El web demana no ser llegit automàticament (robots.txt)")
        return Page(final, text)


def outgoing(fetcher: Fetcher, urls: Iterable[str]) -> list[str]:
    """Webs per visitar d'una llista d'enllaços; les pàgines tipus Linktree s'obren i se n'agafen els seus."""
    out = []
    for url in urls:
        if is_link_hub(url):
            if url not in fetcher._hubs:
                try:
                    fetcher._hubs[url] = external_links(fetcher.page(url))
                except (Skip, httpx.HTTPError):
                    fetcher._hubs[url] = []
            out += fetcher._hubs[url]
        elif worth_visiting(url):
            out.append(url)
    return out
