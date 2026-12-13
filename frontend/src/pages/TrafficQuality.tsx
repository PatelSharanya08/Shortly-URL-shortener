import { useEffect, useState } from 'react';
import { BarChart, Bar, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { business, type RecordData } from '../api/business';
import { defaultRange } from './Performance';
type Group = {
  dimension: string;
  key: string | null;
  title: string | null;
  clicks: number;
  assessed: number;
  flagged: number;
};
type Signal = {
  rule: string;
  severity: string;
  threshold: number;
  observed: number | Record<string, number>;
  points: number;
};
type Assessment = {
  id: string;
  campaign: string;
  window_start: string;
  assessed_at: string;
  risk_score: number | null;
  classification: string;
  signals: Signal[];
  features: { clicks: number };
  model: {
    version: string | null;
    status: string;
    decision: number | null;
    anomalous: boolean | null;
  };
  clicks: number;
};
type Result = {
  totals: { clicks: number; assessed: number; flagged: number };
  groups: Group[];
  assessments: Assessment[];
  nextOffset: number | null;
};
const classes = ['normal', 'suspicious', 'likely_automated', 'unknown', 'unassessed'];
const reason: Record<string, string> = {
  minute_burst: 'Clicks in the busiest minute',
  repeated_visitor: 'Clicks from one visitor key',
  rapid_repeat_interval: 'Median repeat interval (seconds)',
  bot_ua_share: 'Share with automation-like user agents',
  missing_ua_share: 'Share missing a user agent',
  concentrated_traffic: 'Concentration by dimension',
  campaign_spike: 'Clicks above campaign baseline',
};
function label(v: string) {
  return v.replaceAll('_', ' ');
}
function observed(v: Signal['observed']) {
  return typeof v === 'number'
    ? Number(v.toFixed(3)).toString()
    : Object.entries(v)
        .map(([k, n]) => label(k) + ' ' + Math.round(n * 100) + '%')
        .join(', ');
}
function Breakdown({ name, groups }: { name: string; groups: Group[] }) {
  return (
    <section>
      <h3>{name}</h3>
      <div className="business-scroll">
        <table>
          <thead>
            <tr>
              <th>Group</th>
              <th>Clicks</th>
              <th>Assessed</th>
              <th>Flagged</th>
            </tr>
          </thead>
          <tbody>
            {groups.slice(0, 10).map((g) => (
              <tr key={JSON.stringify(g.key)}>
                <th>{label(g.title ?? g.key ?? 'Unspecified')}</th>
                <td>{g.clicks}</td>
                <td>{g.assessed}</td>
                <td>{g.flagged}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
export function TrafficQuality({
  workspace,
  campaigns,
}: {
  workspace: RecordData;
  campaigns: RecordData[];
}) {
  const today = new Intl.DateTimeFormat('sv-SE', {
    timeZone: workspace.timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const [draft, setDraft] = useState({
    ...defaultRange(workspace.timezone),
    to: today,
    campaign: '',
    classification: '',
    link: '',
    source: '',
  });
  const [applied, setApplied] = useState(draft),
    [offset, setOffset] = useState(0),
    [refresh, reload] = useState(0);
  const params = new URLSearchParams(
    Object.entries({ ...applied, offset: String(offset) }).filter(([, v]) => v !== ''),
  ).toString();
  const [state, set] = useState<{ key: string; result?: Result; error?: string }>({ key: '' });
  const key = workspace.id + params + ':' + refresh;
  useEffect(() => {
    let active = true;
    business<Result>('/' + workspace.id + '/traffic-quality?' + params)
      .then((result) => {
        if (active) set({ key, result });
      })
      .catch((err) => {
        if (active) set({ key, error: err.message });
      });
    return () => {
      active = false;
    };
  }, [key, workspace.id, params]);
  const data = state.key === key ? state.result : null;
  const groups = (d: string) => data?.groups.filter((g) => g.dimension === d) ?? [];
  const days = groups('day').sort((a, b) => String(a.key).localeCompare(String(b.key)));
  const field = (k: keyof typeof draft, v: string) => setDraft((prev) => ({ ...prev, [k]: v }));
  const date = (s: string) =>
    new Date(s).toLocaleString(undefined, { timeZone: workspace.timezone, timeZoneName: 'short' });
  return (
    <div className="traffic-quality">
      <form
        className="business-form"
        onSubmit={(e) => {
          e.preventDefault();
          setOffset(0);
          setApplied({ ...draft });
          reload((n) => n + 1);
        }}
      >
        {(['from', 'to'] as const).map((k) => (
          <label key={k}>
            {k === 'from' ? 'From' : 'Through'}
            <input
              type="date"
              required
              value={draft[k]}
              onChange={(e) => field(k, e.target.value)}
            />
          </label>
        ))}
        <label>
          Campaign
          <select value={draft.campaign} onChange={(e) => field('campaign', e.target.value)}>
            <option value="">All campaigns</option>
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Classification
          <select
            value={draft.classification}
            onChange={(e) => field('classification', e.target.value)}
          >
            <option value="">All traffic</option>
            {classes.map((c) => (
              <option key={c} value={c}>
                {label(c)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Link ID
          <input value={draft.link} onChange={(e) => field('link', e.target.value)} />
        </label>
        <label>
          UTM source
          <input value={draft.source} onChange={(e) => field('source', e.target.value)} />
        </label>
        <button>Apply filters</button>
      </form>
      {state.key === key && state.error ? (
        <p role="alert">{state.error}</p>
      ) : !data ? (
        <p>Loading traffic quality...</p>
      ) : !data.totals.clicks ? (
        <p>No clicks match these filters.</p>
      ) : (
        <>
          <div className="performance-kpis">
            {Object.entries({
              'Recorded clicks': data.totals.clicks,
              'Assessed clicks': data.totals.assessed,
              'Flagged clicks': data.totals.flagged,
              'Awaiting assessment': data.totals.clicks - data.totals.assessed,
            }).map(([k, v]) => (
              <article key={k}>
                <h3>{k}</h3>
                <strong>{v}</strong>
              </article>
            ))}
          </div>
          <p>
            Flagged clicks occurred in suspicious or likely automated five-minute campaign windows.
            A shared window score cannot establish an individual visitor's intent.
          </p>
          <section>
            <h3>Flagged clicks by day</h3>
            <ResponsiveContainer width="100%" height={230}>
              <BarChart data={days}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="key" />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="flagged" name="Flagged clicks" fill="#af6535" />
              </BarChart>
            </ResponsiveContainer>
          </section>
          {Object.entries({
            classification: 'Click classifications',
            risk: 'Clicks by risk score',
            campaign: 'Campaigns by flagged clicks',
            link: 'Links by flagged clicks',
            source: 'UTM sources',
            device: 'Devices',
            country: 'Countries',
          }).map(([k, name]) => (
            <Breakdown key={k} name={name} groups={groups(k)} />
          ))}
          <section>
            <h3>Assessment evidence</h3>
            {!data.assessments.length ? (
              <p>No assessed windows in this selection.</p>
            ) : (
              data.assessments.map((a) => (
                <details key={a.id}>
                  <summary>
                    {a.campaign} / {date(a.window_start)} / {label(a.classification)} / score{' '}
                    {a.risk_score ?? 'unavailable'}
                  </summary>
                  <p>
                    {a.clicks} matching clicks of {a.features.clicks} in the full window. Assessed{' '}
                    {date(a.assessed_at)}.
                  </p>
                  {a.signals.length ? (
                    <ul>
                      {a.signals.map((s) => (
                        <li key={s.rule}>
                          {reason[s.rule] ?? s.rule}: {observed(s.observed)} (threshold{' '}
                          {s.threshold}, {s.severity}, +{s.points} points)
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p>
                      {a.classification === 'unknown'
                        ? 'Too few clicks to score.'
                        : 'No rules triggered.'}
                    </p>
                  )}
                  <p>
                    Model: {label(a.model.status)}
                    {a.model.decision !== null
                      ? ' / decision ' +
                        a.model.decision.toFixed(3) +
                        (a.model.anomalous ? ' (anomalous)' : ' (within model boundary)')
                      : ''}
                    {a.model.version ? ' / ' + a.model.version : ''}
                  </p>
                </details>
              ))
            )}
            {offset > 0 && (
              <button onClick={() => setOffset(Math.max(0, offset - 30))}>Previous windows</button>
            )}
            {data.nextOffset !== null && (
              <button onClick={() => setOffset(data.nextOffset!)}>More windows</button>
            )}
          </section>
        </>
      )}
    </div>
  );
}
