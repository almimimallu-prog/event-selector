"""Cerques a l'atzar per a «Troballes»."""

import json
import random
from collections import Counter
from datetime import datetime

import httpx
import pytest
from event_pipeline import explore, search
from event_pipeline.config import TIMEZONE
from event_pipeline.geo import DEFAULT_ZONES
from event_pipeline.topics import _RULES

NOW = datetime(2026, 12, 25, 8, 0, tzinfo=TIMEZONE)
NO_TASTE = search.Taste(Counter(), Counter())


def _client(answer):
    return httpx.Client(transport=httpx.MockTransport(answer))


class Store:
    def __init__(self, **tables):
        self.tables = tables

    def select(self, table, **params):
        return self.tables.get(table, [])


def test_every_topic_has_search_terms():
    assert set(search.TERMS) == {key for key, _ in _RULES}


def test_queries_cover_the_four_directions_with_only_topic_place_and_month():
    found = search.queries(NO_TASTE, Counter(), DEFAULT_ZONES, NOW, random.Random(1))
    assert len(found) == 4 * search.PER_DIRECTION
    assert sum(q.startswith("agenda d'activitats") for q in found) == search.PER_DIRECTION
    assert all(q.endswith(("2026", "2027")) for q in found)


def test_dismissals_lower_a_topic_gradually_and_never_to_zero():
    weights = [search.Taste(Counter(), Counter(musica=n)).weight("musica") for n in (0, 1, 3, 500)]
    assert weights[0] == 1 and weights == sorted(weights, reverse=True) and weights[1] > 0.7
    assert weights[-1] == search.MIN_WEIGHT


def test_likes_make_a_topic_more_resistant_to_dismissals():
    disliked = Counter(musica=4)
    assert search.Taste(Counter(musica=10), disliked).weight("musica") > search.Taste(Counter(), disliked).weight("musica")


def test_towns_with_few_events_weigh_more():
    near, far = search._towns(DEFAULT_ZONES, Counter({"igualada": 99}))
    assert near["Igualada"] < near["Copons"] and "Girona" in far and "Girona" not in near


def test_tavily_asks_for_one_credit_and_returns_the_urls():
    def answer(request):
        body = json.loads(request.content)
        assert request.headers["authorization"] == "Bearer clau"
        assert body["search_depth"] == "basic" and "seguit.cat" in body["exclude_domains"]
        assert len(body["exclude_domains"]) <= search.MAX_EXCLUDED
        return httpx.Response(200, json={"results": [{"url": "https://a.cat/agenda"}, {"title": "sense adreça"}]})
    find = search.tavily(_client(answer), "clau", ["seguit.cat", *(f"w{i}.cat" for i in range(300))])
    assert find("teatre Manresa") == ["https://a.cat/agenda"]


@pytest.mark.parametrize("status", [401, 429, 432, 433])
def test_searches_stop_when_the_key_or_the_quota_fails(status):
    calls = []

    def answer(request):
        calls.append(request)
        return httpx.Response(status)
    out = explore.Candidates(set())
    find = search.tavily(_client(answer), "clau", [])
    assert explore._seed_searches(Store(), [], [], out, find, DEFAULT_ZONES, NOW, random.Random(1)) == 0
    assert len(calls) == 1 and not out.found


def test_search_results_keep_the_page_found_and_skip_known_sites():
    out = explore.Candidates({"seguit.cat"})
    urls = ["https://nou.cat/agenda/gener", "https://nou.cat/altra", "https://seguit.cat/x", "https://www.instagram.com/x"]
    done = explore._seed_searches(Store(), [], [], out, lambda q: urls, DEFAULT_ZONES, NOW, random.Random(1))
    assert done == 4 * search.PER_DIRECTION
    assert {h: c["url"] for h, c in out.found.items()} == {"nou.cat": "https://nou.cat/agenda/gener"}
    assert next(iter(out.found["nou.cat"]["via"])).startswith("la cerca «")


def test_taste_counts_plans_follows_and_dismissals():
    store = Store(user_events=[{"events": {"title": "Concert de jazz", "category": "cultura", "tags": []}}],
                  discovery_marks=[{"discovery_id": "1", "action": "dismissed"}, {"discovery_id": "2", "action": "going"}])
    rows = [{"id": "1", "status": "found", "topic": "fires"}, {"id": "2", "status": "found", "topic": "art"},
            {"id": "3", "status": "followed", "topic": "cinema"}]
    taste = explore._taste(store, rows)
    assert taste.liked == Counter(musica=1, art=1, cinema=1) and taste.disliked == Counter(fires=1)


def test_a_share_of_the_visits_is_for_sites_from_searches():
    linked = [{"host": f"l{i}.cat", "priority": 9, "depth": 1, "status": "queued", "found_via": [{"name": "@x"}]} for i in range(40)]
    searched = [{"host": f"s{i}.cat", "priority": 0, "depth": 1, "status": "queued", "found_via": [{"name": "la cerca «x»"}]}
                for i in range(40)]
    chosen = explore._choose(linked + searched, 30, random.Random(1))
    assert len({r["host"] for r in chosen}) == 30
    assert sum(r["host"].startswith("s") for r in chosen) >= 10


def test_the_key_is_cleaned_of_pasted_line_breaks(monkeypatch):
    from event_pipeline import config
    monkeypatch.setattr(config, "load_dotenv", lambda: None)
    for name in ("SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "GEMINI_API_KEY"):
        monkeypatch.setenv(name, "x")
    monkeypatch.setenv("TAVILY_API_KEY", " clau\n")
    assert config.load_settings().tavily_api_key == "clau"
    monkeypatch.setenv("TAVILY_API_KEY", "\n")
    assert config.load_settings().tavily_api_key is None


def test_a_malformed_key_stops_the_searches_with_a_clear_message():
    with httpx.Client() as client, pytest.raises(search.SearchStopped, match="caràcters"):
        search.tavily(client, "clau\n", [])("teatre")
