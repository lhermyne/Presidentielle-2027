"""Marchés Polymarket sur le score du premier tour : tranches de score et seuils du score de 2022.

Chaque marché devient une loi de probabilité sur le score d'un candidat, découpée en tranches
[borne basse, borne haute[ en %. Le modèle compare ces tranches aux scores simulés.
"""
from __future__ import annotations

import json
import re

from sources import GAMMA_EVENTS, slug

# Les pages de plus de 50 événements ne sont servies que compressées : on pagine par 50.
TAG_EVENTS = "https://gamma-api.polymarket.com/events?tag_slug=french-election&closed=false&limit=50&offset={offset}"
DISCOVERY_PAGES = 6
VOTE_SHARE = re.compile(r"^french-presidential-election-first-round-(?P<candidate>[a-z0-9-]+)-vote-share$")
VOTE_SHARE_TITLE = "Score au premier tour, par tranches"
BEAT_2022 = "french-presidential-election-which-candidates-will-beat-their-2022-first-round-vote-share"
# Résultats officiels du premier tour 2022 (Conseil constitutionnel), en % des exprimés.
RESULTS_2022 = {
    "emmanuel-macron": 27.85, "marine-le-pen": 23.15, "jean-luc-melenchon": 21.95, "eric-zemmour": 7.07,
    "valerie-pecresse": 4.78, "yannick-jadot": 4.63, "jean-lassalle": 3.13, "fabien-roussel": 2.28,
    "nicolas-dupont-aignan": 2.06, "anne-hidalgo": 1.75, "philippe-poutou": 0.77, "nathalie-arthaud": 0.56,
}
BUCKET = re.compile(r"^\s*(?:<\s*(?P<below>\d+(?:[.,]\d+)?)|(?P<low>\d+(?:[.,]\d+)?)\s*[-–]\s*(?P<high>\d+(?:[.,]\d+)?)|(?P<above>\d+(?:[.,]\d+)?)\s*\+)\s*%?\s*$")


def _number(text):
    return float(text.replace(",", ".")) if text is not None else None


def parse_bucket(label):
    """« <12% » → (None, 12) ; « 12-15% » → (12, 15) ; « 24%+ » → (24, None)."""
    match = BUCKET.match((label or "").replace("%+", "+%"))
    if not match:
        return None
    if match["below"]:
        return None, _number(match["below"])
    if match["above"]:
        return _number(match["above"]), None
    return _number(match["low"]), _number(match["high"])


def _yes_price(market):
    try:
        outcomes = json.loads(market["outcomes"]) if isinstance(market.get("outcomes"), str) else market.get("outcomes")
        prices = json.loads(market["outcomePrices"]) if isinstance(market.get("outcomePrices"), str) else market.get("outcomePrices")
        price = float(prices[outcomes.index("Yes")])
    except (KeyError, ValueError, TypeError, IndexError):
        return None
    return price if 0 <= price <= 1 else None


def _liquidity(market):
    try:
        return float(market.get("liquidity") or 0)
    except (TypeError, ValueError):
        return 0.0


def _open(markets):
    return [market for market in markets if not market.get("closed") and market.get("active", True)]


def _event(raw):
    events = raw if isinstance(raw, list) else [raw]
    if not events or not isinstance(events[0], dict) or not events[0].get("markets"):
        raise ValueError("Événement Polymarket absent ou schéma modifié.")
    return events[0]


def _record(event, candidate, key, title, buckets, captured_at, liquidity=None):
    total = sum(bucket["liquidity"] for bucket in buckets) if liquidity is None else liquidity
    return {"id": key, "candidate": candidate, "title": title, "event": event.get("slug"),
            "url": f"https://polymarket.com/event/{event.get('slug', '')}", "capturedAt": captured_at,
            "updatedAt": event.get("updatedAt"), "liquidity": round(total, 2),
            "buckets": buckets}


def parse_vote_share(raw, captured_at):
    """Marché en tranches de score d'un candidat."""
    event = _event(raw)
    match = VOTE_SHARE.match(event.get("slug", ""))
    if not match:
        raise ValueError("Ce n'est pas un marché de score du premier tour.")
    buckets = []
    for market in _open(event["markets"]):
        bounds, price = parse_bucket(market.get("groupItemTitle")), _yes_price(market)
        if bounds and price is not None:
            buckets.append({"lower": bounds[0], "upper": bounds[1], "probability": price * 100, "liquidity": _liquidity(market)})
    if len(buckets) < 2:
        raise ValueError("Moins de deux tranches de score exploitables.")
    buckets.sort(key=lambda bucket: -1 if bucket["lower"] is None else bucket["lower"])
    candidate = match["candidate"]
    return [_record(event, candidate, f"vote-share-{candidate}", VOTE_SHARE_TITLE, buckets, captured_at)]


def parse_beat_2022(raw, captured_at):
    """Un marché par candidat : dépassera-t-il son score de 2022 ? Deux tranches autour de ce seuil."""
    event = _event(raw)
    records = []
    for market in _open(event["markets"]):
        candidate = slug(market.get("groupItemTitle") or "")
        threshold, price = RESULTS_2022.get(candidate), _yes_price(market)
        if threshold is None or price is None:
            continue
        liquidity = _liquidity(market)
        buckets = [{"lower": None, "upper": threshold, "probability": (1 - price) * 100, "liquidity": liquidity},
                   {"lower": threshold, "upper": None, "probability": price * 100, "liquidity": liquidity}]
        title = f"Au-dessus de son score de 2022 ({threshold:.2f} %)".replace(".", ",")
        records.append(_record(event, candidate, f"beat-2022-{candidate}", title, buckets, captured_at, liquidity))
    if not records:
        raise ValueError("Aucun candidat de 2022 exploitable.")
    return records


def parse_score_event(raw, captured_at):
    event = _event(raw)
    if event.get("slug") == BEAT_2022:
        return parse_beat_2022(event, captured_at)
    return parse_vote_share(event, captured_at)


def score_event_slugs(pages):
    """Marchés de score repérés parmi les événements ouverts de l'étiquette « french-election »."""
    slugs = set()
    for page in pages:
        for event in page or []:
            name = event.get("slug", "") if isinstance(event, dict) else ""
            if VOTE_SHARE.match(name) or name == BEAT_2022:
                slugs.add(name)
    return sorted(slugs)


def discover_score_events(fetch):
    pages = []
    for index in range(DISCOVERY_PAGES):
        page = json.loads(fetch(TAG_EVENTS.format(offset=50 * index)))
        if not isinstance(page, list):
            raise ValueError("Liste d'événements Polymarket absente ou schéma modifié.")
        pages.append(page)
        if len(page) < 50:
            break
    return score_event_slugs(pages)


def event_url(event_slug):
    return GAMMA_EVENTS + event_slug
