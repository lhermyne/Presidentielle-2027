// Marchés Polymarket sur le score du premier tour, lus en direct dans la page.
// Même lecture que pipeline/score_markets.py : chaque marché devient une loi du score d'un candidat,
// découpée en tranches [borne basse, borne haute[ en %.
import { GAMMA_EVENTS, TIMEOUT_MS, number, slug, yesPrice } from './liveMarket.js';

const VOTE_SHARE = /^french-presidential-election-first-round-([a-z0-9-]+)-vote-share$/;
const VOTE_SHARE_TITLE = 'Score au premier tour, par tranches';
export const BEAT_2022 = 'french-presidential-election-which-candidates-will-beat-their-2022-first-round-vote-share';
// Résultats officiels du premier tour 2022 (Conseil constitutionnel), en % des exprimés.
export const RESULTS_2022 = Object.freeze({
  'emmanuel-macron': 27.85, 'marine-le-pen': 23.15, 'jean-luc-melenchon': 21.95, 'eric-zemmour': 7.07,
  'valerie-pecresse': 4.78, 'yannick-jadot': 4.63, 'jean-lassalle': 3.13, 'fabien-roussel': 2.28,
  'nicolas-dupont-aignan': 2.06, 'anne-hidalgo': 1.75, 'philippe-poutou': 0.77, 'nathalie-arthaud': 0.56,
});
const BUCKET = /^\s*(?:<\s*(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)\s*\+)\s*%?\s*$/;

// « <12% » → [null, 12] ; « 12-15% » → [12, 15] ; « 24%+ » → [24, null].
export function parseBucket(label) {
  const match = BUCKET.exec(String(label ?? '').replace('%+', '+%'));
  if (!match) return null;
  const [, below, low, high, above] = match;
  if (below) return [null, number(below)];
  if (above) return [number(above), null];
  return [number(low), number(high)];
}

const isOpen = market => !market.closed && market.active !== false;

function record(event, candidate, id, title, buckets, capturedAt, liquidity) {
  return {
    id,
    candidate,
    title,
    event: event.slug,
    url: `https://polymarket.com/event/${event.slug ?? ''}`,
    capturedAt,
    updatedAt: event.updatedAt,
    liquidity,
    buckets,
    live: true,
  };
}

function parseVoteShare(event, candidate, capturedAt) {
  const buckets = event.markets.filter(isOpen).flatMap(market => {
    const bounds = parseBucket(market.groupItemTitle);
    const price = yesPrice(market);
    if (!bounds || price === null) return [];
    return [{ lower: bounds[0], upper: bounds[1], probability: price * 100, liquidity: number(market.liquidity) ?? 0 }];
  });
  if (buckets.length < 2) throw new Error('Moins de deux tranches de score exploitables.');
  buckets.sort((a, b) => (a.lower ?? -1) - (b.lower ?? -1));
  const liquidity = buckets.reduce((total, bucket) => total + bucket.liquidity, 0);
  return [record(event, candidate, `vote-share-${candidate}`, VOTE_SHARE_TITLE, buckets, capturedAt, liquidity)];
}

function parseBeat2022(event, capturedAt) {
  return event.markets.filter(isOpen).flatMap(market => {
    const candidate = slug(market.groupItemTitle ?? '');
    const threshold = RESULTS_2022[candidate];
    const price = yesPrice(market);
    if (threshold === undefined || price === null) return [];
    const liquidity = number(market.liquidity) ?? 0;
    const buckets = [
      { lower: null, upper: threshold, probability: (1 - price) * 100, liquidity },
      { lower: threshold, upper: null, probability: price * 100, liquidity },
    ];
    const title = `Au-dessus de son score de 2022 (${threshold.toLocaleString('fr-FR', { minimumFractionDigits: 2 })} %)`;
    return [record(event, candidate, `beat-2022-${candidate}`, title, buckets, capturedAt, liquidity)];
  });
}

export function parseScoreEvent(raw, capturedAt) {
  const event = Array.isArray(raw) ? raw[0] : raw;
  if (!event?.markets?.length) throw new Error('Événement Polymarket absent ou schéma modifié.');
  if (event.slug === BEAT_2022) return parseBeat2022(event, capturedAt);
  const match = VOTE_SHARE.exec(event.slug ?? '');
  if (!match) throw new Error('Ce n’est pas un marché de score du premier tour.');
  return parseVoteShare(event, match[1], capturedAt);
}

async function fetchScoreEvent(eventSlug, capturedAt, signal) {
  const response = await fetch(GAMMA_EVENTS + eventSlug, { signal });
  if (!response.ok) throw new Error(`Polymarket ${response.status}`);
  return parseScoreEvent(await response.json(), capturedAt);
}

// Les événements repérés par la collecte de la nuit, relus en parallèle ; un échec garde le relevé.
export async function fetchLiveScoreMarkets(nightly, signal) {
  const slugs = [...new Set((nightly ?? []).map(market => market.event).filter(Boolean))];
  if (!slugs.length) return null;
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const combined = AbortSignal.any ? AbortSignal.any([signal, timeout]) : timeout;
  const capturedAt = new Date().toISOString();
  const results = await Promise.allSettled(slugs.map(eventSlug => fetchScoreEvent(eventSlug, capturedAt, combined)));
  const markets = results.flatMap(result => result.status === 'fulfilled' ? result.value : []);
  return markets.length ? { capturedAt, markets } : null;
}
