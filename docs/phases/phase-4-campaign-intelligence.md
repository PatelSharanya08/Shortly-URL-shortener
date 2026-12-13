# Phase 4 campaign investigations

## Start an investigation

Apply backend/db/phase4.sql once to an existing Phase 3 database. Fresh Compose volumes run it after the earlier migrations. In PowerShell, from backend:

```powershell
Get-Content -Raw db/phase4.sql | docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U postgres -d url_shortener
npm run intelligence:install
```

The default worker executable is python on the API host. To use a virtual environment, install intelligence/requirements.txt with that interpreter and set INTELLIGENCE_PYTHON to its executable path before starting the API. Deploy the intelligence directory alongside backend. The API resolves worker.py relative to its own compiled or source directory. INTELLIGENCE_PYTHONPATH is optional for nonstandard package installations.

Open **Intelligence** inside a workspace. Choose a campaign or all campaigns, choose inclusive local dates and ask, for example, ?Why did ROAS decline?? or ?Which sources have suspicious traffic?? The selectors define scope; campaign names and date phrases in the question do not override them. The graph compares against the immediately preceding period of equal calendar length. The form starts with the last 30 completed workspace dates.

The default intent parser handles English marketing terms locally. Optionally set INTELLIGENCE_OLLAMA_MODEL to the name of an already-installed Ollama model that supports structured JSON output, with Ollama listening on the API host's loopback port 11434. The local model receives the sanitized question for intent recognition. When several reads are eligible, it can prioritize the next read using intent labels, tool names, coverage counts and period change percentages. Free-text event records and credentials stay outside model requests. The graph controls tool execution and evidence-based synthesis. No provider account is required. A failed optional model call falls back to local intent rules and records the limitation.

## Walk through a decline

1. Express checks authentication, workspace role, selected campaign and date range. It assigns a UUID, saves the sanitized question and starts a Python LangGraph subprocess.
2. The intent node identifies the relevant business topics. The supervisor builds an allowlist from scope, intents and observed evidence; the optional local model prioritizes competing eligible reads. The supervisor requests campaign metrics, inspects coverage and asks for the previous-period comparison when investigating change.
3. A measured fall in ROAS, attributed conversion rate or conversions can trigger funnel, segment and configuration tools. Flagged traffic can trigger a quality lookup. A direct device or source question requests that evidence even without a decline.
4. Each tool result returns to shared state. The supervisor sees prior results and failed calls. Each tool can run once. Unsupported questions can finish without invoking a tool.
5. The synthesis node reports observed values and explicitly identified hypotheses. For falling ROAS it looks at attributed purchase revenue and spend. For a possible mix shift it compares segment volumes and conversion rates across periods. A recent campaign edit or flagged window cannot establish the cause of a change.
6. Node validates the structured result and checks that evidence references resolve to successful calls. Findings and pending recommendations are saved transactionally. An owner or admin can record a review decision. Decisions have no campaign execution callback.

Example of an appropriate distinction: an increase in flagged clicks and a decline in attributed conversions can both be confirmed observations. The possibility that traffic composition affected conversions is a hypothesis. Comparing assessment coverage, attribution completeness and placement traffic is a review task. It would take controlled or independently corroborated evidence to establish causality.

## Graph and tool contracts

intelligence/graph.py builds one StateGraph with interpret, supervisor, tool and synthesize nodes. Conditional edges route the supervisor to a tool or to synthesis. State contains the question, selected campaign, inferred intents, completed tool evidence, failures and structured findings. This design uses one orchestrator for a shared investigation. Specialized functions provide evidence without separate agents maintaining competing copies of state.

The Python worker sends JSON lines over private stdin/stdout pipes. For example, a request can be `{"kind":"tool","name":"get_campaign_metrics"}`. The host validates the name against a fixed enum, supplies the authorized workspace/campaign/date scope and returns `{"ok":true,"output":{...}}` or `{"ok":false}`. Python cannot select another workspace, issue arbitrary SQL or call a campaign mutation through this interface. The process environment is restricted to runtime paths and local planner configuration. It is trusted application code, not a security sandbox for user-written Python.

| Tool | Evidence returned |
|---|---|
| get_campaign_metrics | Phase 2 current metrics, currency, periods, traffic coverage and up to five campaigns ranked by available purchase CPA. Ranking is relative to the scope and supplies no business target. |
| compare_campaign_periods | Current, previous and relative-change fields from campaignReport, including its null semantics. |
| get_traffic_quality | Phase 3 counts, up to eight source groups and up to three highest-risk assessed windows with rule names. Unassessed clicks remain visible. |
| analyze_conversion_funnel | Recorded clicks, conversions, attributed conversions, purchases, attributed purchases and conversion rate in both periods. Stage transitions, abandoned checkouts and visitor cohorts are unavailable. |
| get_channel_performance | Current and previous Phase 2 channel and UTM-source results for the union of the five busiest groups in each period. Missing segment values remain unavailable. |
| get_device_performance | The same bounded comparison at device grain. |
| detect_metric_anomalies | Phase 2 metrics with an absolute relative period change of at least 25%. This screen can overemphasize small baselines and does not estimate statistical significance. |
| get_campaign_changes | Up to 20 most recent recorded edits to status, budget, currency, objective, channel and start/end dates within the selected range. Capture begins at migration; previous values cannot be reconstructed before that point. |

backend/src/modules/intelligence/tools.ts projects the existing reports. Per-investigation promises cache the report and preceding-period report. No KPI formulas or fraud rules are reimplemented in Python. Separate SQL reads can observe new ingestion or edits during an investigation, so the saved evidence is the record of what each call saw.

## Findings, confidence and approval

Observations and hypotheses contain text and references to named tool outputs. Each recommendation includes a title, rationale, suggested next steps, related entity, priority, confidence and supporting evidence. Confidence is a qualitative indication for reviewing the recommendation, not a calibrated probability. Incomplete assessment coverage lowers confidence in source recommendations. Fewer than five attributed purchases lowers confidence in a CPA review. Fifty or more flagged clicks raises traffic-review priority. These are prototype review heuristics. A null ROAS, unavailable period baseline or empty result does not justify claiming a decline.

Viewers can inspect workspace investigations. Members, admins and owners can start them. Only owners and admins can approve, reject or dismiss a pending recommendation. The first decision is recorded with reviewer and timestamp. Repeating it is idempotent; competing different decisions receive 409. The browser renders saved evidence as text. Approval records a human decision and leaves campaign budgets, status, URLs and traffic handling untouched.

## Persistence, observability and limits

The phase4.sql migration creates investigations, investigation_recommendations and campaign_change_history. A PostgreSQL AFTER UPDATE trigger captures tracked old/new campaign field values in the same transaction as the edit, including changes made outside the UI. It does not audit spend rows, ad-platform changes, external landing pages or historical marketing experiments.

Each run records its ID, creator, workspace, scope, status, tool inputs, bounded aggregate outputs, graph transitions, step durations, attempt counts, final findings and review state. The trace lists selected tools and observed evidence. Private model deliberation, bearer tokens, raw click rows, visitor keys and raw user agents are unnecessary. Question text is stored and shared with workspace readers; use business questions without secrets or customer details. Common bearer/token patterns, emails and URL query strings receive best-effort redaction, not a general PII guarantee.

The local policy path records zero LLM tokens and zero estimated LLM cost. Optional Ollama uses reported prompt/evaluation counts when supplied; hosting cost is unavailable. If Ollama fails, unknown token usage remains null. Tool failures produce sanitized errors and partial results if other evidence is available. There are no automatic tool retries; each attempt is recorded as one. Runs with no available requested evidence fail. An unsupported question returns a limitation and no recommendations.

The HTTP request waits for a bounded subprocess (90-second worker timeout). Missing Python dependencies or a terminated worker produce a failed run that remains inspectable. Reading history reconciles running records older than five minutes as interrupted. There is no distributed queue, cross-process graph resumption or automatic replay. For larger workloads, separate job execution from API latency, retain checkpointed tool evidence and specify data retention and review policies.
