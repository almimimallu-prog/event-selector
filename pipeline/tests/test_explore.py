"""«Descobrir»: enllaços de les fonts → webs nous amb actes futurs."""

import random
from datetime import datetime

import httpx
import pytest
from event_pipeline import crawl, explore
from event_pipeline.config import TIMEZONE
from event_pipeline.models import ExtractedEvent
from event_pipeline.topics import main_topic, topic_of

NOW = datetime(2026, 12, 25, 8, 0, tzinfo=TIMEZONE)


def _ld(name, start, city, extra=""):
    return (f'<script type="application/ld+json">{{"@type":"Event","name":"{name}","startDate":"{start}",'
            f'"location":{{"name":"Sala","address":{{"addressLocality":"{city}"}}}}{extra}}}</script>')


HOME = """<html><head><title>Ateneu de Capellades</title><meta name="description" content="Cultura &amp; barri"></head><body>
<a href="/historia">Història de l'agenda</a><a href="/agenda/2026/11/un-concert-concret">Concert</a>
<a href="/agenda">Agenda</a><a href="https://www.instagram.com/x">IG</a><a href="https://veí.example.cat">x</a>
<a href="https://colla.cat/qui-som">La Colla</a></body></html>"""
PAGES = {
    "https://ateneu.cat/": HOME,
    "https://ateneu.cat/agenda": _ld("Concert de jazz", "2027-01-10T19:00:00+01:00", "Capellades")
    + _ld("Taller de ceràmica", "2027-01-12T18:00:00+01:00", "Capellades")
    + _ld("Ja passat", "2026-11-01T18:00:00+01:00", "Capellades")
    + _ld("Xerrada llunyana", "2027-01-12T18:00:00+01:00", "Girona")
    + _ld("Festival de Girona", "2027-01-20T18:00:00+01:00", "Girona"),
    "https://linktr.ee/ateneu": '<a href="https://ateneu.cat/entrades">Web</a><a href="https://wa.me/34">WA</a>',
    "https://prohibit.cat/": HOME,
    "https://prohibit.cat/robots.txt": "User-agent: *\nDisallow: /",
    "https://botiga.cat/": "<title>Botiga</title><p>Sabates</p>",
    "https://colla.cat/": "<title>Colla</title><p>Res</p>",
}


def _client(pages=PAGES):
    def answer(request):
        url = str(request.url)
        if url == "https://intern.cat/":
            return httpx.Response(302, headers={"location": "http://127.0.0.1/admin"})
        if url in pages:
            return httpx.Response(200, text=pages[url], headers={"content-type": "text/html; charset=utf-8"})
        return httpx.Response(404, text="")
    return httpx.Client(transport=httpx.MockTransport(answer))


def _no_llm(text, context):
    raise AssertionError("No s'havia de gastar Gemini")


class FakeStore:
    def __init__(self, **tables):
        self.tables = {"sources": [], "raw_items": [], "events": [], "discoveries": [], **tables}

    def select(self, table, **params):
        return self.tables[table][int(params.get("offset", 0)):]

    def insert(self, table, rows, on_conflict=None):
        new = [{"id": f"d{len(self.tables[table]) + i}", "found_at": None, **r} for i, r in enumerate(rows)]
        self.tables[table] += new
        return new

    def update(self, table, values, **filters):
        for row in self.tables[table]:
            if filters["id"] == f"eq.{row['id']}":
                row.update(values)

    def by_host(self):
        return {r["host"]: r for r in self.tables["discoveries"]}


@pytest.mark.parametrize("url", ["http://127.0.0.1/", "http://localhost/", "http://[::1]/", "ftp://a.cat/", "mailto:a@b.cat",
                                 "http://nas.local/", "https://user:pw@a.cat/", "http://a.cat:8080/", "javascript:alert(1)"])
def test_only_public_web_links_are_followed(url):
    assert crawl.host_of(url) is None and not crawl.worth_visiting(url)


@pytest.mark.parametrize(("url", "expected"), [
    ("https://www.teatre.cat/x", True), ("https://ca-es.facebook.com/x", False), ("https://maps.app.goo.gl/x", False),
    ("https://www.google.es/maps", False), ("https://lu.ma/x", False), ("https://xarxanet.org", True),
])
def test_social_networks_and_services_are_ignored(url, expected):
    assert crawl.worth_visiting(url) is expected


@pytest.mark.parametrize(("url", "site"), [
    ("https://entrades.teatre.cat/x?y=1", ("teatre.cat", "https://teatre.cat/")),
    ("https://www.ateneu.cat/acte/1", ("ateneu.cat", "https://www.ateneu.cat/")),
    ("https://entrades.cat/", ("entrades.cat", "https://entrades.cat/")),
    ("https://palau.shop.secutix.com/list", None), ("https://guia.barcelona.cat/ca/x", None), ("https://seu.poble.cat/", None),
])
def test_ticket_shops_lead_to_the_organiser(url, site):
    assert crawl.site_of(url) == site


def test_links_from_sources_weigh_more_than_links_from_known_events():
    found = explore.Candidates(set())
    for i in range(20):
        found.add(["https://molt-vist.cat/"], f"acte {i}", from_event=True)
    found.add(["https://nou.cat/"], "@compte")
    found.add(["https://nou.cat/a"], "@altre")
    assert [r["host"] for r in explore._new_rows(found, NOW)] == ["nou.cat", "molt-vist.cat"]


@pytest.mark.parametrize(("html", "name"), [
    ("<title>Inici | Teatre Auditori</title>", "Teatre Auditori"), ("<title>Agenda</title>", "lloc.cat"),
    ('<title>X</title><meta property="og:site_name" content="L\'Ateneu">', "L'Ateneu"),
])
def test_site_name(html, name):
    assert explore._title(html, "lloc.cat") == name


def test_urls_in_text_drops_final_punctuation():
    assert crawl.urls_in_text("Info: www.lloc.cat/agenda. o (https://altre.cat/x)!") == [
        "https://www.lloc.cat/agenda", "https://altre.cat/x"]


def test_agenda_link_prefers_the_listing():
    assert crawl.agenda_link(crawl.Page("https://ateneu.cat/", HOME)) == "https://ateneu.cat/agenda"


def test_agenda_link_is_not_the_page_of_a_single_event():
    page = crawl.Page("https://m.cat/", '<a href="/concerts/alosa/">Alosa</a><a href="/ca/actualitat/agenda/">Què passa</a>')
    assert crawl.agenda_link(page) == "https://m.cat/ca/actualitat/agenda/"
    assert crawl.agenda_link(crawl.Page("https://m.cat/", '<a href="/concerts/alosa/">Alosa</a>')) is None


def test_link_hubs_are_opened_and_replaced_by_their_links():
    with _client() as client:
        assert crawl.outgoing(crawl.Fetcher(client), ["https://linktr.ee/ateneu"]) == ["https://ateneu.cat/entrades"]


@pytest.mark.parametrize("url", ["https://prohibit.cat/", "https://intern.cat/", "https://noexisteix.cat/"])
def test_robots_private_redirects_and_errors_are_skipped(url):
    with _client() as client, pytest.raises(crawl.Skip):
        crawl.Fetcher(client).page(url)


def test_run_finds_a_site_from_a_caption_and_queues_its_links():
    store = FakeStore(
        sources=[{"id": "s1", "name": "IG", "type": "instagram", "handle": "anoia", "url": "https://www.instagram.com/anoia/",
                  "status": "active", "config": {"adapter": "instagram", "website": None}},
                 {"id": "s2", "name": "Aurora", "type": "web", "handle": None, "url": "https://www.aurora.cat/", "status": "paused",
                  "config": {"adapter": "llm"}}],
        raw_items=[{"id": "r1", "source_id": "s1", "url": "https://www.instagram.com/p/1",
                    "payload": {"caption": "Entrades a linktr.ee: https://linktr.ee/ateneu i https://aurora.cat/x"}}],
        events=[{"id": "e1", "title": "Taller de CERÀMICA", "start_at": "2027-01-12T17:00:00+00:00",
                 "url": "https://botiga.cat/p/1", "registration_url": None}])
    with _client() as client:
        totals = explore.run(store, client, _no_llm, NOW, rng=random.Random(1))

    rows = store.by_host()
    assert set(rows) == {"ateneu.cat", "botiga.cat", "colla.cat"}  # ni l'Aurora (ja seguida) ni xarxes socials
    ateneu = rows["ateneu.cat"]
    assert (ateneu["status"], ateneu["adapter"], ateneu["url"]) == ("found", "jsonld", "https://ateneu.cat/agenda")
    assert ateneu["title"] == "Ateneu de Capellades" and ateneu["description"] == "Cultura & barri"
    assert ateneu["found_via"] == [{"name": "@anoia", "url": "https://www.instagram.com/p/1"}]
    # Fora: el que ja ha passat, el que l'app ja té (taller) i el que és lluny i no és especial (xerrada de Girona).
    assert [(e["title"], e["far"], e["topic"]) for e in ateneu["events"]] == [
        ("Concert de jazz", False, "musica"), ("Festival de Girona", True, "fires")]
    assert rows["botiga.cat"]["status"] == "empty"
    assert (rows["colla.cat"]["status"], rows["colla.cat"]["depth"]) == ("queued", 2)
    assert totals == {"queued": 3, "visited": 2, "found": 1, "searches": 0}


def test_llm_reads_pages_without_structured_data_until_the_budget_ends():
    text = "<title>Casal</title><body>" + "<p>Club de lectura 14 de gener, 18 h. Capellades</p>" + "<p>Dies 15 de febrer i 3/4/2027</p>" + "x " * 200
    event = ExtractedEvent(is_event=True, title="Club de lectura", start=datetime(2027, 1, 14, 18), city="Capellades",
                           category="cultura", summary_ca="Trobada de lectors", confidence=0.9)
    calls = []

    def llm(content, context):
        calls.append(context.name)
        if len(calls) > 1:
            raise explore.LlmBudget
        return [event]

    row = {"depth": 3, "priority": 1, "found_at": None, "status": "queued", "next_visit_at": NOW.isoformat()}
    store = FakeStore(discoveries=[{"id": h, "host": f"{h}.cat", "url": f"https://{h}.cat/", **row} for h in ("a", "b")])
    with _client({"https://a.cat/": text, "https://b.cat/": text}) as client:
        totals = explore.run(store, client, llm, NOW)
    assert totals == {"queued": 0, "visited": 1, "found": 1, "searches": 0}
    assert sorted(r["status"] for r in store.tables["discoveries"]) == ["found", "queued"]  # el segon, un altre dia


def test_choose_mixes_the_most_linked_with_random_ones():
    queue = [{"host": f"h{i}", "priority": 100 - i, "depth": 1} for i in range(50)]
    chosen = [r["host"] for r in explore._choose(queue, 9, random.Random(3))]
    assert chosen[:6] == [f"h{i}" for i in range(6)] and len(set(chosen)) == 9


def test_topics():
    assert topic_of("Nit de JAZZ al celler") == "musica"
    assert topic_of("Fira de la muntanya") == "fires"
    assert topic_of("Dissabte obert", "esport_natura") == "esport"
    assert topic_of("Carlos Núñez", "cultura", "Concert dins del festival") == "musica"
    assert topic_of("Dissabte obert", "cultura") == "altres"
    assert main_topic(["art", "musica", "musica"]) == "musica" and main_topic([]) == "altres"
