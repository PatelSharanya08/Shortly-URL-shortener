import { useEffect, useState } from 'react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
  ResponsiveContainer,
} from 'recharts';
import { business, type RecordData } from '../api/business';
import { authedFetch } from '../api/authedFetch';

const names = {
  clicks: 'Clicks',
  paidTaggedClicks: 'Paid-tagged clicks',
  uniqueVisitors: 'Unique visitors',
  conversions: 'Conversions',
  conversionValue: 'Conversion value',
  revenue: 'Purchase revenue',
  attributedRevenue: 'Attributed revenue',
  spend: 'Recorded spend',
  conversionRate: 'Conversion rate',
  cpc: 'Blended CPC',
  cpa: 'Purchase CPA',
  roas: 'ROAS',
  aov: 'AOV',
} as const;
type Key = keyof typeof names;
type Metrics = Record<Key, number | null>;
type Segment = Metrics & { id: string | null; label: string };
type Point = Metrics & { bucket: string };
type Report = {
  trafficQuality:Record<'current'|'previous',{assessedClicks:number;flaggedClicks:number}>;
  currency: string;
  timezone: string;
  current: Metrics;
  previous: Metrics;
  changePercent: Metrics;
  previousPeriod: { from: string; to: string };
  series: Point[];
  breakdowns: Record<string, Segment[]>;
};
const monetary = new Set([
  'conversionValue',
  'spend',
  'revenue',
  'attributedRevenue',
  'cpc',
  'cpa',
  'aov',
]);
const numeric = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
function display(key: Key, value: number | null, currency: string) {
  if (value == null) return 'Unavailable';
  if (monetary.has(key)) return currency + ' ' + numeric.format(value);
  return numeric.format(value) + (key === 'conversionRate' ? '%' : key === 'roas' ? 'x' : '');
}
export function defaultRange(zone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const part = (key: string) => parts.find((p) => p.type === key)!.value;
  const today = Date.parse(part('year') + '-' + part('month') + '-' + part('day'));
  const ago = (n: number) => new Date(today - n * 86400000).toISOString().slice(0, 10);
  return { from: ago(30), to: ago(1) };
}
const palette = ['#287ac2', '#cc6928', '#5d9239'];
function Trend({
  title,
  data,
  keys,
  zone,
}: {
  title: string;
  data: Point[];
  keys: Key[];
  zone: string;
}) {
  const label = (value: unknown) => {
    const s = String(value);
    return s.endsWith('Z')
      ? new Date(s).toLocaleString(undefined, {
          timeZone: zone,
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          timeZoneName: 'short',
        })
      : s;
  };
  return (
    <section>
      <h3>{title}</h3>
      {data.some((p) => keys.some((k) => p[k] !== null)) ? (
        <ResponsiveContainer width="100%" height={240}>
          <LineChart data={data}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="bucket" tickFormatter={label} minTickGap={32} />
            <YAxis />
            <Tooltip labelFormatter={label} />
            <Legend />
            {keys.map((k, i) => (
              <Line
                key={k}
                dataKey={k}
                name={names[k]}
                stroke={palette[i]}
                strokeWidth={2}
                dot={data.length < 40}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      ) : (
        <p>No values available for this breakdown.</p>
      )}
    </section>
  );
}
function Ranking({
  title,
  data,
  currency,
  cost,
}: {
  title: string;
  data: Segment[];
  currency: string;
  cost: boolean;
}) {
  const [sortKey, setSortKey] = useState<Key>('clicks');
  const columns: Key[] = cost
    ? ['clicks', 'uniqueVisitors', 'conversions', 'revenue', 'spend', 'roas']
    : ['clicks', 'uniqueVisitors', 'conversions', 'revenue'];
  const ranked = [...data].sort((a, b) => (b[sortKey] ?? -Infinity) - (a[sortKey] ?? -Infinity));
  return (
    <section>
      <h3>{title}</h3>
      {!data.length ? (
        <p>No matching records.</p>
      ) : (
        <div className="business-scroll">
          <label>
            Rank by
            <select value={sortKey} onChange={(e) => setSortKey(e.target.value as Key)}>
              {columns.map((k) => (
                <option key={k} value={k}>
                  {names[k]}
                </option>
              ))}
            </select>
          </label>
          <table>
            <thead>
              <tr>
                {['Name', ...columns.map((k) => names[k])].map((v) => (
                  <th key={v}>{v}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ranked.slice(0, 10).map((r) => (
                <tr key={r.id ?? '_missing'}>
                  <th>{r.label}</th>
                  {columns.map((k) => (
                    <td key={k}>{r[k] === null ? 'N/A' : display(k, r[k], currency)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
export function Performance({
  workspace,
  campaigns,
  dedicated,
}: {
  workspace: RecordData;
  campaigns: RecordData[];
  dedicated: boolean;
}) {
  const initial = {
    ...defaultRange(workspace.timezone),
    interval: 'day',
    campaign: dedicated ? (campaigns[0]?.id ?? '') : '',
    channel: '',
    source: '',
    medium: '',
    device: '',
    country: '',
    link: '',
  };
  const [draft, setDraft] = useState(initial),
    [applied, setApplied] = useState(initial);
  const params = new URLSearchParams(
    Object.entries(applied).filter(([, v]) => v !== ''),
  ).toString();
  const base = '/' + workspace.id + '/analytics/report';
  const [state, set] = useState<{ params: string; report?: Report; error?: string }>({
    params: '',
  });
  const [request, setRequest] = useState(0);
  const [exportError, setExportError] = useState('');
  useEffect(() => {
    let live = true;
    set({ params: '' });
    if (!dedicated || applied.campaign)
      business<Report>(base + '?' + params)
        .then((report) => {
          if (live) set({ params, report });
        })
        .catch((err) => {
          if (live) set({ params, error: err.message });
        });
    return () => {
      live = false;
    };
  }, [base, params, dedicated, applied.campaign, request]);
  const field = (key: keyof typeof draft, value: string) =>
    setDraft((v) => ({ ...v, [key]: value }));
  async function download() {
    setExportError('');
    try {
      const response = await authedFetch('/api/v1/workspaces' + base + '.csv?' + params);
      if (!response.ok) throw new Error('Export failed (' + response.status + ')');
      const url = URL.createObjectURL(await response.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = 'campaign-performance.csv';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setExportError(e instanceof Error ? e.message : 'Export failed');
    }
  }
  if (dedicated && !campaigns.length) return <p>Create a campaign to view its performance.</p>;
  const report = state.params === params ? state.report : undefined;
  return (
    <div className="performance">
      <form
        className="business-form"
        onSubmit={(e) => {
          e.preventDefault();
          setApplied({ ...draft });
          setRequest((n) => n + 1);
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
            {!dedicated && <option value="">All campaigns</option>}
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Interval
          <select value={draft.interval} onChange={(e) => field('interval', e.target.value)}>
            {['hour', 'day', 'week', 'month'].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <details>
          <summary>Traffic filters</summary>
          {(['channel', 'source', 'medium', 'device', 'country', 'link'] as const).map((k) => (
            <label key={k}>
              {k === 'link' ? 'Link ID' : k}
              <input value={draft[k]} onChange={(e) => field(k, e.target.value)} />
            </label>
          ))}
        </details>
        <button>Apply filters</button>
      </form>
      {state.params === params && state.error ? (
        <p role="alert">{state.error}</p>
      ) : !report ? (
        <p>Loading performance...</p>
      ) : (
        <>
          <p>
            {report.timezone} / Compared with {report.previousPeriod.from} through{' '}
            {report.previousPeriod.to}
          </p>
          <p>Traffic quality: {report.trafficQuality.current.flaggedClicks} flagged clicks among {report.trafficQuality.current.assessedClicks} assessed. All {report.current.clicks} clicks contribute to the report.</p>
          <div className="performance-kpis">
            {(Object.keys(names) as Key[]).map((k) => (
              <article key={k}>
                <h3>{names[k]}</h3>
                <strong>{display(k, report.current[k], report.currency)}</strong>
                <small>
                  Previous {display(k, report.previous[k], report.currency)}
                  {report.changePercent[k] !== null
                    ? ' (' + numeric.format(report.changePercent[k]) + '%)'
                    : ''}
                </small>
              </article>
            ))}
          </div>
          <button onClick={download}>Export trend CSV</button>
          {exportError && <p role="alert">{exportError}</p>}
          <Trend
            title="Traffic and conversions"
            data={report.series}
            keys={['clicks', 'uniqueVisitors', 'conversions']}
            zone={report.timezone}
          />
          <Trend
            title={'Revenue and spend (' + report.currency + ')'}
            data={report.series}
            keys={['revenue', 'spend']}
            zone={report.timezone}
          />
          {Object.entries({
            campaign: 'Campaign performance',
            link: 'Link performance',
            channel: 'Campaign channels',
            source: 'UTM sources',
            medium: 'UTM media',
            utmCampaign: 'UTM campaigns',
            referrer: 'Referring origins',
            device: 'Devices',
            country: 'Countries',
          }).map(([k, title]) => (
            <Ranking
              key={k}
              cost={['campaign', 'channel'].includes(k)}
              title={title}
              data={report.breakdowns[k]}
              currency={report.currency}
            />
          ))}
        </>
      )}
    </div>
  );
}
