import {Intelligence} from './Intelligence';
import { TrafficQuality } from './TrafficQuality';
import { Performance } from './Performance';
import { useEffect, useState } from 'react';
import { business, type RecordData as Row } from '../api/business';
import { BusinessForm, type Field } from '../components/BusinessForm';
const sections = ['Overview', 'Campaign analytics', 'Traffic quality', 'Intelligence', 'Campaigns', 'Links', 'Conversions', 'Spend', 'Settings'];
const workspaceFields: Field[] = ['name', 'business_name', 'timezone', 'currency'].map((key) => ({
  key,
}));
const statuses = ['draft', 'active', 'paused', 'completed', 'archived'];
const campaignFields: Field[] = [
  { key: 'name' },
  { key: 'description', optional: true },
  {
    key: 'objective',
    choices: ['traffic', 'leads', 'sales', 'registrations', 'engagement', 'custom'],
  },
  {
    key: 'channel',
    choices: ['organic_social', 'paid_social', 'search', 'email', 'referral', 'direct', 'other'],
  },
  { key: 'budget', type: 'number' },
  { key: 'currency' },
  { key: 'start_date', type: 'date', optional: true },
  { key: 'end_date', type: 'date', optional: true },
  { key: 'status', choices: statuses },
];
const linkFields: Field[] = [
  { key: 'longUrl', label: 'Destination URL', type: 'url' },
  ...['source', 'medium', 'campaign', 'term', 'content'].map((k) => ({
    key: 'utm_' + k,
    optional: true,
  })),
];
const spendFields: Field[] = [
  { key: 'spend_date', type: 'date' },
  { key: 'amount', type: 'number' },
  { key: 'currency' },
  { key: 'source' },
  { key: 'external_reference', optional: true },
];
function useList(path: string, revision: number) {
  const [state, set] = useState({ path: '', revision: -1, rows: [] as Row[], error: '' });
  useEffect(() => {
    let live = true;
    business<Row[]>(path)
      .then((rows) => {
        if (live) set({ path, revision, rows, error: '' });
      })
      .catch((e) => {
        if (live) set({ path, revision, rows: [], error: e.message });
      });
    return () => {
      live = false;
    };
  }, [path, revision]);
  const current = state.path === path && state.revision === revision;
  return { rows: current ? state.rows : [], error: current ? state.error : '', loading: !current };
}
function Table({ rows, fields }: { rows: Row[]; fields: string[] }) {
  if (!rows.length) return <p>No records yet.</p>;
  return (
    <div className="business-scroll">
      <table>
        <thead>
          <tr>
            {fields.map((f) => (
              <th key={f}>{f.replaceAll('_', ' ')}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id ?? r.event_id ?? r.user_id}>
              {fields.map((f) => (
                <td key={f}>{r[f] ?? '-'}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function Management() {
  const [revision, refresh] = useState(0),
    [selected, select] = useState('');
  const list = useList('', revision);
  const active = list.rows.find((w) => w.id === selected) ?? list.rows[0];
  return (
    <main className="business">
      <h1>Workspaces</h1>
      {list.error && <p role="alert">{list.error}</p>}
      {list.loading ? (
        <p>Loading workspaces...</p>
      ) : (
        <>
          {active && (
            <label>
              Active workspace{' '}
              <select value={active.id} onChange={(e) => select(e.target.value)}>
                {list.rows.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <details open={!active}>
            <summary>Create workspace</summary>
            <BusinessForm
              title="Create workspace"
              fields={workspaceFields}
              initial={{ timezone: 'UTC', currency: 'USD' }}
              save={async (v) => {
                const w = await business('', 'POST', v);
                select(w.id);
                refresh((n) => n + 1);
              }}
            />
          </details>
          {active && (
            <Workspace key={active.id} w={active} onChange={() => refresh((n) => n + 1)} />
          )}
        </>
      )}
    </main>
  );
}
function Workspace({ w, onChange }: { w: Row; onChange: () => void }) {
  const [tab, setTab] = useState('Overview'),
    [rev, refresh] = useState(0),
    [selected, select] = useState(''),
    [search, setSearch] = useState(''),
    [status, setStatus] = useState('');
  const base = '/' + w.id,
    list = useList(base + '/campaigns', rev);
  const filtered = list.rows.filter(
    (c) => c.name.toLowerCase().includes(search.toLowerCase()) && (!status || c.status === status),
  );
  const campaign = filtered.find((c) => c.id === selected) ?? filtered[0];
  const write = w.role !== 'viewer';
  return (
    <>
      <nav className="business-nav">
        {sections.map((s) => (
          <button
            key={s}
            aria-pressed={s === tab}
            onClick={() => {
              setTab(s);
              setSearch('');
              setStatus('');
            }}
          >
            {s}
          </button>
        ))}
      </nav>
      <h2>{tab}</h2>
      {tab === 'Overview' || tab === 'Campaign analytics' ? (
        list.loading ? <p>Loading campaigns...</p> : list.error ? <p role="alert">{list.error}</p> :
        <Performance key={w.id+tab} workspace={w} campaigns={list.rows} dedicated={tab==='Campaign analytics'}/>
      ) : tab === 'Intelligence' ? (list.loading ? <p>Loading campaigns...</p> : list.error ? <p role="alert">{list.error}</p> : <Intelligence workspace={w} campaigns={list.rows}/>) : tab === 'Traffic quality' ? (list.loading ? <p>Loading campaigns...</p> : list.error ? <p role="alert">{list.error}</p> : <TrafficQuality workspace={w} campaigns={list.rows}/>) : tab === 'Settings' ? (
        <>
          <p>
            {w.name} / {w.business_name} / {w.timezone} / {w.currency} / {w.role}
          </p>
          {['owner', 'admin'].includes(w.role) && (
            <BusinessForm
              title="Update workspace"
              fields={workspaceFields}
              initial={w}
              save={async (v) => {
                await business(base, 'PATCH', v);
                onChange();
              }}
            />
          )}
          <Members w={w} />
        </>
      ) : (
        <>
          {tab === 'Campaigns' && (
            <>
              <label>
                Search campaigns{' '}
                <input value={search} onChange={(e) => setSearch(e.target.value)} />
              </label>
              <label>
                Status{' '}
                <select value={status} onChange={(e) => setStatus(e.target.value)}>
                  <option value="">All</option>
                  {statuses.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              {write && (
                <details>
                  <summary>Create campaign</summary>
                  <BusinessForm
                    title="Create campaign"
                    fields={campaignFields}
                    initial={{ currency: w.currency, budget: '0' }}
                    save={async (v) => {
                      const c = await business(base + '/campaigns', 'POST', campaignData(v));
                      setSearch('');
                      setStatus('');
                      select(c.id);
                      refresh((n) => n + 1);
                    }}
                  />
                </details>
              )}
            </>
          )}
          {list.loading ? (
            <p>Loading campaigns...</p>
          ) : list.error ? (
            <p role="alert">{list.error}</p>
          ) : !campaign ? (
            <p>No matching campaigns.</p>
          ) : (
            <>
              <label>
                Campaign{' '}
                <select value={campaign.id} onChange={(e) => select(e.target.value)}>
                  {filtered.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <Campaign
                key={campaign.id + tab}
                base={base}
                c={campaign}
                tab={tab}
                write={write}
                changed={() => refresh((n) => n + 1)}
              />
            </>
          )}
        </>
      )}
    </>
  );
}
function campaignData(v: Record<string, string>) {
  return {
    ...v,
    budget: Number(v.budget),
    start_date: v.start_date || null,
    end_date: v.end_date || null,
  };
}
function Members({ w }: { w: Row }) {
  const [rev, refresh] = useState(0),
    path = '/' + w.id + '/members',
    list = useList(path, rev);
  return (
    <>
      <h3>Members</h3>
      {list.loading
        ? 'Loading...'
        : list.error || <Table rows={list.rows} fields={['name', 'email', 'role']} />}
      {w.role === 'owner' && (
        <BusinessForm
          title="Add registered member"
          fields={[
            { key: 'email', type: 'email' },
            { key: 'role', choices: ['viewer', 'member', 'admin'] },
          ]}
          save={async (v) => {
            await business(path, 'POST', v);
            refresh((n) => n + 1);
          }}
        />
      )}
    </>
  );
}
function Campaign({
  base,
  c,
  tab,
  write,
  changed,
}: {
  base: string;
  c: Row;
  tab: string;
  write: boolean;
  changed: () => void;
}) {
  const path = base + '/campaigns/' + c.id;
  return (
    <>
      {tab === 'Campaigns' && (
        <>
          <h3>{c.name}</h3>
          <p>{c.description}</p>
          <Table
            rows={[c]}
            fields={[
              'status',
              'objective',
              'channel',
              'start_date',
              'end_date',
              'budget',
              'currency',
            ]}
          />
          {write && (
            <details>
              <summary>Edit campaign</summary>
              <BusinessForm
                title="Save campaign"
                fields={campaignFields}
                initial={c}
                save={async (v) => {
                  await business(path, 'PATCH', campaignData(v));
                  changed();
                }}
              />
            </details>
          )}
        </>
      )}
      {(tab === 'Links' || tab === 'Campaigns') && <Links path={path} base={base} write={write} />}
      {(tab === 'Conversions' || tab === 'Campaigns') && (
        <Conversions path={base + '/events/conversions'} c={c} write={write} />
      )}
      {(tab === 'Spend' || tab === 'Campaigns') && (
        <Spend path={path + '/spend'} base={base} c={c} write={write} />
      )}
    </>
  );
}
function Links({ path, base, write }: { path: string; base: string; write: boolean }) {
  const [rev, refresh] = useState(0),
    [message, setMessage] = useState(''),
    list = useList(path + '/links', rev);
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setMessage('Copied');
    } catch {
      setMessage('Clipboard unavailable. Select the URL to copy it.');
    }
  }
  return (
    <section>
      <h3>Campaign links</h3>
      {write && (
        <BusinessForm
          title="Create link"
          fields={linkFields}
          save={async (v) => {
            await business(
              path + '/links',
              'POST',
              Object.fromEntries(Object.entries(v).filter(([, x]) => x)),
            );
            refresh((n) => n + 1);
          }}
        />
      )}
      {list.loading
        ? 'Loading links...'
        : list.error ||
          (!list.rows.length
            ? 'No links yet.'
            : list.rows.map((l) => (
                <article key={l.id}>
                  <p>
                    {l.shortUrl} <button onClick={() => copy(l.shortUrl)}>Copy short URL</button>
                  </p>
                  <p>
                    {l.trackingUrl}{' '}
                    <button onClick={() => copy(l.trackingUrl)}>Copy tracking URL</button>
                  </p>
                  {write && (
                    <details>
                      <summary>Edit link</summary>
                      <BusinessForm
                        title="Update link"
                        fields={linkFields}
                        initial={{ ...l, longUrl: l.destination_url }}
                        save={async (v) => {
                          await business(
                            base + '/links/' + l.id,
                            'PATCH',
                            Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x || null])),
                          );
                          refresh((n) => n + 1);
                        }}
                      />
                    </details>
                  )}
                </article>
              )))}
      <p role="status">{message}</p>
    </section>
  );
}
function Conversions({ path, c, write }: { path: string; c: Row; write: boolean }) {
  const [rev, refresh] = useState(0),
    list = useList(path + '?campaign_id=' + c.id, rev);
  return (
    <section>
      <h3>Conversion records</h3>
      {list.loading
        ? 'Loading conversions...'
        : list.error || (
            <Table
              rows={list.rows}
              fields={['event_type', 'occurred_at', 'value', 'currency', 'attribution_model']}
            />
          )}
      {write && (
        <details>
          <summary>Record conversion</summary>
          <BusinessForm
            title="Record conversion"
            fields={[
              { key: 'event_type' },
              { key: 'click_id', optional: true },
              { key: 'value', type: 'number', optional: true },
              { key: 'currency' },
            ]}
            initial={{ currency: c.currency }}
            save={async (v) => {
              await business(path, 'POST', {
                event_id: crypto.randomUUID(),
                campaign_id: c.id,
                event_type: v.event_type,
                click_id: v.click_id || undefined,
                value: v.value ? Number(v.value) : undefined,
                currency: v.currency,
                occurred_at: new Date().toISOString(),
              });
              refresh((n) => n + 1);
            }}
          />
        </details>
      )}
    </section>
  );
}
function Spend({ path, base, c, write }: { path: string; base: string; c: Row; write: boolean }) {
  const [rev, refresh] = useState(0),
    [result, setResult] = useState(''),
    [busy, setBusy] = useState(false),
    [from, setFrom] = useState(''),
    [to, setTo] = useState('');
  const filter = new URLSearchParams();
  if (from) filter.set('from', from);
  if (to) filter.set('to', to);
  const list = useList(path + '?' + filter, rev);
  async function upload(file?: File) {
    if (!file) return;
    setBusy(true);
    try {
      const r = await business<{
        imported: number;
        duplicates: number;
        errors: { row: number; message: string }[];
      }>(base + '/spend/import', 'POST', await file.text());
      setResult(
        [
          r.imported + ' imported',
          r.duplicates + ' duplicates',
          ...r.errors.map((e) => 'Row ' + e.row + ' ' + e.message),
        ].join(' | '),
      );
      refresh((n) => n + 1);
    } catch (e) {
      setResult(e instanceof Error ? e.message : 'Import failed');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section>
      <h3>Spend records</h3>
      <label>
        From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
      </label>
      <label>
        Through <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
      </label>
      {list.loading
        ? 'Loading spend...'
        : list.error || (
            <Table
              rows={list.rows}
              fields={['spend_date', 'amount', 'currency', 'source', 'external_reference']}
            />
          )}
      {write && (
        <>
          <BusinessForm
            title="Add spend"
            fields={spendFields}
            initial={{ currency: c.currency, source: 'manual' }}
            save={async (v) => {
              await business(path, 'POST', {
                ...v,
                amount: Number(v.amount),
                external_reference: v.external_reference || null,
              });
              refresh((n) => n + 1);
            }}
          />
          {list.rows.map((row) => (
            <details key={row.id}>
              <summary>
                Edit {row.spend_date.slice(0, 10)} {row.source} ({row.amount} {row.currency})
              </summary>
              <BusinessForm
                title="Save spend"
                fields={spendFields}
                initial={row}
                save={async (v) => {
                  await business(base + '/spend/' + row.id, 'PATCH', {
                    ...v,
                    amount: Number(v.amount),
                    external_reference: v.external_reference || null,
                  });
                  refresh((n) => n + 1);
                }}
              />
            </details>
          ))}
          <label>
            Import workspace spend CSV{' '}
            <input
              type="file"
              accept=".csv,text/csv"
              disabled={busy}
              onChange={(e) => {
                void upload(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>
          <p role="status">{busy ? 'Importing...' : result}</p>
        </>
      )}
    </section>
  );
}
