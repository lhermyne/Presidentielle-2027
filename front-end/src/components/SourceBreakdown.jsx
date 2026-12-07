import { SOURCE_IDS, SOURCE_LABELS } from '../../../model/forecast.mjs';
import { percent } from '../lib/format.js';

const signed = (value, digits = 2) => `${value > 0 ? '+' : ''}${value.toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
const relative = (correction, base) => `${signed(base > 0 ? correction / base * 100 : 0, 1)} %`;

function CorrectionCell({ correction, base, missing }) {
  return <td>{signed(correction)}{missing ? ' *' : ''}<small className="cell-detail">{relative(correction, base)}</small></td>;
}

function UncertaintyTable({ rows }) {
  const number = value => value.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return (
    <>
      <h2 className="signal-heading">Incertitude mesurée</h2>
      <p className="metric-description">
        Écart-type en points. D’abord la mesure du jour : précision de la moyenne des sondages et bruit de chaque source.
        Puis l’incertitude d’ici au scrutin, mesurée sur les présidentielles de 2002 à 2022 : c’est elle qui domine.
      </p>
      <div className="table-scroll" tabIndex={0} role="region" aria-label="Incertitude mesurée par candidat">
        <table>
          <thead><tr><th scope="col">Candidat</th><th scope="col">Sondages</th><th scope="col">Polymarket</th><th scope="col">Baromètre</th><th scope="col">Wikipédia</th><th scope="col">Mesure du jour</th><th scope="col">D’ici au scrutin</th><th scope="col">Largeur à 90 %</th></tr></thead>
          <tbody>
            {rows.map(row => (
              <tr key={row.id}>
                <th scope="row">{row.name}</th>
                <td>{number(row.uncertainty.polls)}</td><td>{number(row.uncertainty.polymarket)}</td>
                <td>{number(row.uncertainty.barometer)}</td><td>{number(row.uncertainty.wikipedia)}</td>
                <td><strong>{number(row.uncertainty.base)}</strong></td>
                <td><strong>{number(row.uncertainty.horizon)}</strong></td>
                <td>{number(row.upper - row.lower)} pts</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function ForecastEffects({ result, names }) {
  const mix = result.sourceMix;
  const limits = result.adjustmentLimits;
  return (
    <>
      <p className="metric-description">
        Socle issu de tous les sondages, puis bonus ou malus relatifs du baromètre, de Wikipédia et de Google Trends. Une dynamique proche de zéro
        n’a pas d’effet et les très fortes variations sont comprimées en douceur. Les scores sont ensuite ramenés à 100 %. Polymarket
        ne modifie pas ce centre : il repondère les simulations selon ses probabilités, ce qui déplace les scores, les qualifications et les victoires.
      </p>
      <div className="table-scroll" tabIndex={0} role="region" aria-label="Effets des sources par candidat">
        <table>
          <thead>
            <tr>
              <th scope="col">Candidat</th><th scope="col">Socle sondages</th><th scope="col">Polymarket</th><th scope="col">Baromètre</th>
              <th scope="col">Wikipédia</th><th scope="col">Google Trends</th><th scope="col">Renormalisation</th>
              <th scope="col">Centre ajusté</th><th scope="col">Projection simulée</th>
            </tr>
          </thead>
          <tbody>
            {result.rows.map(row => (
              <tr key={row.id}>
                <th scope="row">{row.name}</th>
                <td>{percent(row.pollScore)}</td>
                <CorrectionCell correction={row.corrections.polymarket} base={row.pollScore} />
                <CorrectionCell correction={row.corrections.barometer} base={row.pollScore} missing={mix.barometer.missing?.includes(row.id)} />
                <CorrectionCell correction={row.corrections.wikipedia} base={row.pollScore} missing={mix.wikipedia.missing?.includes(row.id)} />
                <CorrectionCell correction={row.corrections.trends} base={row.pollScore} missing={mix.trends.missing?.includes(row.id)} />
                <td>{signed(row.renormalization)}</td>
                <td>{percent(row.center)}</td>
                <td><strong>{percent(row.score)}</strong></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="source-caption">
        Corrections en points, et en % du score sondé dessous. * Signal manquant : aucune correction, la dynamique n’est pas comptée comme nulle.
        Baromètre réglé à ×{limits.barometerScale.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} et Wikipédia à ×{limits.wikipediaScale.toLocaleString('fr-FR', { maximumFractionDigits: 2 })}. Baromètre mesuré sur {mix.barometer.windowDays ?? '—'} jours glissants, Wikipédia face à sa moyenne passée sur la même demi-vie.
        Chaque actualisation repart du socle sondé.
      </p>
      <p className="metric-description">
        <strong>Polymarket : {result.marketFusion.active ? 'effet actif' : 'sans effet sur ce scénario'}.</strong> {result.marketFusion.reason}
        {result.marketFusion.active && ` Candidats comparés : ${result.marketFusion.compared.map(id => names[id] ?? id).join(', ')}.`}
      </p>
      <div className="component-methods">
        {SOURCE_IDS.map(id => <p key={id}><strong>{SOURCE_LABELS[id]} · {percent(mix[id].effective)}.</strong> {mix[id].reason}</p>)}
      </div>
    </>
  );
}

function bucketLabel(bucket) {
  const bound = value => `${value.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} %`;
  if (bucket.lower === null) return `Moins de ${bound(bucket.upper)}`;
  if (bucket.upper === null) return `${bound(bucket.lower)} et plus`;
  return `${bound(bucket.lower)} à ${bound(bucket.upper)}`;
}

function ScoreMarketTable({ market, name }) {
  return (
    <>
      <p className="source-caption">
        <a href={market.url} target="_blank" rel="noreferrer"><strong>{name}</strong> · {market.title}</a>
        {market.active ? '' : ' · sans effet (tranches trop peu simulées)'}
      </p>
      <div className="table-scroll" tabIndex={0} role="region" aria-label={`${name} : ${market.title}`}>
        <table>
          <thead><tr><th scope="col">Tranche</th><th scope="col">Polymarket</th><th scope="col">Simulé</th></tr></thead>
          <tbody>
            {market.buckets.map(bucket => (
              <tr key={`${bucket.lower}-${bucket.upper}`}>
                <th scope="row">{bucketLabel(bucket)}</th>
                <td>{percent(bucket.market)}</td>
                <td>{percent(bucket.model)}{bucket.compared ? '' : ' *'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function ScoreMarkets({ result, names }) {
  const markets = result?.marketFusion?.scores ?? [];
  if (!markets.length) return null;
  return (
    <>
      <h2 className="signal-heading">Marchés de score</h2>
      <p className="metric-description">
        Probabilités Polymarket que le candidat finisse dans chaque tranche, ramenées à 100 %, face à la part des simulations
        qui y tombent avant l’effet du marché (« Simulé »). Les simulations sont repondérées vers le marché, comme pour les places. * Tranche simulée moins de 10 fois : non comparée.
        Un marché dont les prix totalisent moins de 80 % ou plus de 120 %, ou de moins de 1 000 $ de liquidité, est ignoré.
      </p>
      {markets.map(market => <ScoreMarketTable key={market.id} market={market} name={names[market.candidate] ?? market.candidate} />)}
    </>
  );
}

function WikipediaDynamics({ result, names }) {
  const periods = result?.sourceMix?.wikipedia?.periods ?? {};
  const rows = Object.entries(periods).sort((a, b) => b[1].dynamic - a[1].dynamic);
  if (!rows.length) return null;
  const daily = value => Math.round(value).toLocaleString('fr-FR');
  return (
    <>
      <h2 className="signal-heading">Dynamique Wikipédia</h2>
      <p className="metric-description">
        Consultations des 7 derniers jours (médiane, pics d’un jour neutralisés) face à la moyenne passée, où chaque jour
        compte deux fois moins tous les {result.sourceMix.wikipedia.halfLife} jours, comme les sondages. C’est cette évolution qui donne le bonus ou malus.
      </p>
      <div className="table-scroll" tabIndex={0} role="region" aria-label="Dynamique des consultations Wikipédia">
        <table>
          <thead><tr><th scope="col">Personnalité</th><th scope="col">Moyenne passée</th><th scope="col">7 derniers jours</th><th scope="col">Évolution</th></tr></thead>
          <tbody>
            {rows.map(([id, signal]) => (
              <tr key={id}>
                <th scope="row">{names[id] ?? id}</th>
                <td>{daily(signal.referenceDaily)} / jour</td>
                <td>{daily(signal.currentDaily)} / jour</td>
                <td>{signed(signal.change, 0)} %</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export default function SourceBreakdown({ result, data }) {
  const names = Object.fromEntries(data.candidates.map(candidate => [candidate.id, candidate.name]));
  const barometer = result?.sourceMix?.barometer;
  const dynamics = Object.entries(barometer?.periods ?? {})
    .filter(([id]) => names[id])
    .sort((a, b) => b[1].score - a[1].score);
  return (
    <section className="source-breakdown">
      <details key={result?.error ? 'signals' : 'forecast'} open={Boolean(result?.error)}>
        <summary>Vérifier l’effet de chaque source et consulter les dynamiques</summary>
        {result?.rows?.length > 0 && <><ForecastEffects result={result} names={names} /><ScoreMarkets result={result} names={names} /><UncertaintyTable rows={result.rows} /></>}
        <h2 className="signal-heading">Dynamique du baromètre</h2>
        <p className="metric-description">
          Dynamique pondérée en ‰ sur les {barometer?.windowDays ?? '—'} derniers jours, la mémoire des sondages : c’est elle qui donne le bonus ou malus.
          Être premier de ce classement ne signifie pas être favori à l’élection.
        </p>
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Dynamique brute du baromètre">
          <table>
            <thead><tr><th scope="col">Personnalité</th><th scope="col">Dynamique pondérée</th><th scope="col">Plateformes</th></tr></thead>
            <tbody>
              {dynamics.map(([id, signal]) => (
                <tr key={id}><th scope="row">{names[id] ?? id}</th><td>{signed(signal.score)} ‰</td><td>{signal.coverage}/4</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        {!dynamics.length && <p>Aucune dynamique récente exploitable.</p>}
        <WikipediaDynamics result={result} names={names} />
      </details>
    </section>
  );
}
