import { useEffect, useState, type FormEvent } from 'react';
import { business, type RecordData } from '../api/business';
import { defaultRange } from './Performance';

type Finding = { text: string; evidence: string[] };
type Advice = {
  title: string;
  description: string;
  priority: string;
  confidence: string;
  related: string;
  nextSteps: string[];
  evidence: string[];
};
type Summary = {
  id: string;
  question: string;
  status: string;
  date_from: string;
  date_to: string;
  campaign_id: string | null;
};
type Step = {
  node: string;
  name?: string;
  inputs?: unknown;
  output?: unknown;
  error?: string;
  durationMs: number;
  attempt: number;
};
type Investigation = Summary & {
  duration_ms: number | null;
  error: string | null;
  steps: Step[];
  result: {
    observations: Finding[];
    hypotheses: Finding[];
    limitations: string[];
    usage: {
      planner: string;
      model?: string;
      inputTokens: number | null;
      outputTokens: number | null;
      estimatedCost: number | null;
    };
  } | null;
  recommendations: { id: string; content: Advice; decision: string; decided_at: string | null }[];
};
function Evidence({ refs, run }: { refs: string[]; run: Investigation }) {
  return (
    <details>
      <summary>Supporting evidence</summary>
      {refs.map((name) => (
        <div key={name}>
          <strong>{name.replaceAll('_', ' ')}</strong>
          <pre>{JSON.stringify(run.steps.find((s) => s.name === name)?.output, null, 2)}</pre>
        </div>
      ))}
    </details>
  );
}
export function Intelligence({
  workspace,
  campaigns,
}: {
  workspace: RecordData;
  campaigns: RecordData[];
}) {
  const base = '/' + workspace.id + '/intelligence';
  const [question, ask] = useState(''),
    [campaign, select] = useState(''),
    [range, setRange] = useState(() => defaultRange(workspace.timezone));
  const [history, setHistory] = useState<Summary[]>([]),
    [page, setPage] = useState(0),
    [revision, reload] = useState(0);
  const [run, setRun] = useState<Investigation | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [listState, setListState] = useState('Loading...');
  useEffect(() => {
    let active = true;
    setListState('Loading...');
    business<Summary[]>(base + '/investigations?offset=' + page * 30)
      .then((v) => {
        if (active) {
          setHistory(v);
          setListState('');
        }
      })
      .catch((e) => {
        if (active) setListState(e.message);
      });
    return () => {
      active = false;
    };
  }, [base, page, revision]);
  async function act(fn: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Request failed');
    } finally {
      setBusy(false);
    }
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    await act(async () => {
      const result = await business<Investigation>(base + '/investigations', 'POST', {
        question,
        campaign: campaign || undefined,
        ...range,
      });
      setRun(result);
      setPage(0);
      reload((n) => n + 1);
    });
  }
  async function open(id: string) {
    await act(async () => setRun(await business<Investigation>(base + '/investigations/' + id)));
  }
  async function decide(id: string, decision: string) {
    if (!run) return;
    await act(async () => {
      await business(base + '/recommendations/' + id, 'PATCH', { decision });
      setRun(await business<Investigation>(base + '/investigations/' + run.id));
    });
  }
  const canDecide = ['owner', 'admin'].includes(workspace.role);
  return (
    <div className="intelligence">
      {workspace.role !== 'viewer' && (
        <form onSubmit={submit} className="business-form">
          <label>
            Campaign
            <select value={campaign} onChange={(e) => select(e.target.value)}>
              <option value="">All workspace campaigns</option>
              {campaigns.map((c) => (
                <option value={c.id} key={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          {(['from', 'to'] as const).map((k) => (
            <label key={k}>
              {k === 'from' ? 'From' : 'Through'}
              <input
                required
                type="date"
                value={range[k]}
                onChange={(e) => setRange({ ...range, [k]: e.target.value })}
              />
            </label>
          ))}
          <label className="investigation-question">
            Performance question
            <textarea
              rows={2}
              required
              minLength={3}
              maxLength={1000}
              value={question}
              placeholder="Why did purchase ROAS decline?"
              onChange={(e) => ask(e.target.value)}
            />
          </label>
          <button disabled={busy}>Investigate</button>
        </form>
      )}
      {busy && <p role="status">Working...</p>}
      {error && <p role="alert">{error}</p>}
      <details>
        <summary>Investigation history</summary>
        {listState ? (
          <p>{listState}</p>
        ) : history.length === 0 ? (
          <p>No investigations on this page.</p>
        ) : (
          <ul>
            {history.map((i) => (
              <li key={i.id}>
                <button disabled={busy} onClick={() => open(i.id)}>
                  {i.question}
                </button>{' '}
                {i.status} / {i.date_from} to {i.date_to}
              </li>
            ))}
          </ul>
        )}
        {page > 0 && <button onClick={() => setPage((n) => n - 1)}>Previous</button>}
        {history.length === 30 && <button onClick={() => setPage((n) => n + 1)}>Next</button>}
      </details>
      {run && (
        <section>
          <h3>{run.question}</h3>
          <p>
            {campaigns.find((c) => c.id === run.campaign_id)?.name ?? 'Workspace'} / {run.date_from}{' '}
            through {run.date_to} / {run.status}
            {run.duration_ms !== null ? ' / ' + (run.duration_ms / 1000).toFixed(1) + ' s' : ''}
          </p>
          {run.status === 'running' && (
            <button disabled={busy} onClick={() => open(run.id)}>
              Refresh investigation
            </button>
          )}
          {run.error && <p role="alert">{run.error}</p>}
          {run.result && (
            <>
              {(['observations', 'hypotheses'] as const).map((k) => (
                <section key={k}>
                  <h3>
                    {k === 'observations' ? 'Confirmed observations' : 'Hypotheses to investigate'}
                  </h3>
                  {run.result![k].length ? (
                    run.result![k].map((f, i) => (
                      <article key={i}>
                        <p>{f.text}</p>
                        <Evidence refs={f.evidence} run={run} />
                      </article>
                    ))
                  ) : (
                    <p>None supported by this investigation.</p>
                  )}
                </section>
              ))}
              {run.result.limitations.length > 0 && (
                <section>
                  <h3>Evidence limits</h3>
                  <ul>
                    {run.result.limitations.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ul>
                </section>
              )}
              <section>
                <h3>Recommendations</h3>
                {!run.recommendations.length && (
                  <p>No recommendation supported by the available evidence.</p>
                )}
                {run.recommendations.map((r) => (
                  <article key={r.id}>
                    <h4>{r.content.title}</h4>
                    <p>
                      {r.content.related} / {r.content.priority} priority / {r.content.confidence}{' '}
                      confidence
                    </p>
                    <p>{r.content.description}</p>
                    <ol>
                      {r.content.nextSteps.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ol>
                    <Evidence refs={r.content.evidence} run={run} />
                    <p>
                      Review decision: {r.decision}
                      {r.decided_at ? ' / ' + new Date(r.decided_at).toLocaleString() : ''}
                    </p>
                    {r.decision === 'pending' && canDecide && (
                      <>
                        {(['approved', 'rejected', 'dismissed'] as const).map((d, i) => (
                          <button key={d} disabled={busy} onClick={() => decide(r.id, d)}>
                            {['Approve', 'Reject', 'Dismiss'][i]}
                          </button>
                        ))}
                      </>
                    )}
                  </article>
                ))}
              </section>
              <p>
                Planner: {run.result.usage.planner} / Input tokens:{' '}
                {run.result.usage.inputTokens ?? 'unavailable'} / Output tokens:{' '}
                {run.result.usage.outputTokens ?? 'unavailable'} / Estimated cost:{' '}
                {run.result.usage.estimatedCost ?? 'unavailable'}
              </p>
            </>
          )}
          <details>
            <summary>Execution trace</summary>
            <p>Investigation {run.id}</p>
            {run.steps.map((s, i) => (
              <details key={i}>
                <summary>
                  {s.node}
                  {s.name ? ' / ' + s.name : ''} / {s.durationMs} ms
                </summary>
                <pre>
                  {JSON.stringify(
                    { inputs: s.inputs, output: s.output, error: s.error, attempt: s.attempt },
                    null,
                    2,
                  )}
                </pre>
              </details>
            ))}
          </details>
        </section>
      )}
    </div>
  );
}
