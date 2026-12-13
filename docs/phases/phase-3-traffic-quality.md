# Phase 3 traffic quality

## Run the worker and dashboard

Fresh Compose volumes apply phase3.sql after the Phase 2 migration. For an existing Phase 2 database, apply it once before starting this API version. From backend in PowerShell:

```powershell
Get-Content -Raw db/phase3.sql | docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U postgres -d url_shortener
npm run ml:install
npm run quality:assess -- --demo
npm run quality:assess
```

The demo generates 64 synthetic training windows plus one burst in memory. It prints its dataset label and model status and does not connect to PostgreSQL. A ready model has a version and decision value. Model import or fitting failures produce a rules-only demonstration. No accuracy or fraud-rate estimate follows from this example.

The normal command scores real stored clicks for all workspaces once. The worker loads backend/.env and reuses ml/db.py. Use --workspace UUID for a single tenant, --watch to repeat after a five-minute pause, or --from and --to for an explicit UTC-aligned, half-open backfill. For example:

```sh
npm run quality:assess -- --workspace WORKSPACE_UUID --from 2026-12-01T00:00:00Z --to 2026-12-02T00:00:00Z
```

Open **Traffic quality** in a workspace. Dates use its timezone. Classification, campaign, link ID and UTM source restrict the counted clicks. Open an assessment to see its five-minute campaign context, signal evidence and model result. Filtering by one link changes matching-click counts while retaining the original full-window evidence.

## Assessment grain and features

The unit scored is a nonempty five-minute UTC **campaign window**. Every click included in that window receives its assessment ID. When 100 clicks occur together, one window score can contribute 100 flagged clicks. It does not identify which of the 100 visitors were automated. Source or link breakdowns identify where flagged traffic was observed. Unknown means the worker processed the window but found too few clicks; unassessed means no completed run has attached a result.

ml/quality_features.sql reads the existing Kafka consumer output. It computes:

| Feature | Observation |
|---|---|
| Volume and velocity | Click count, clicks per five minutes divided by five, and maximum count in a single minute |
| Visitor repetition | Coverage of the workspace HMAC visitor key, distinct keys divided by known-key clicks, and maximum clicks from one known key |
| Timing | Median seconds between successive clicks from the same known key within the window, ordered by timestamp and click row ID |
| Concentration | Largest known device, country, UTM source and referrer share of all clicks. Missing keys do not form a dominant category |
| User agent | Fractions with missing/blank UA and automation-like UA or existing bot device classification |
| Conversion evidence | Fraction of clicks with a recorded attributed conversion during that same window after the click |

The database performs partition counts, lag and percentile aggregation. Python receives aggregated features and target row IDs. Raw IPs, visitor keys, user-agent strings and individual destination URLs are unnecessary for fitting. Missing numeric ML features use -1, outside the measured nonnegative range. No dwell-time, independently verified engagement or delayed-purchase rate is assumed. Short conversion windows and ingestion lag limit the conversion feature.

## Model lifecycle and scoring policy

For each workspace and run, the default target range is the last 24 hours ending at the most recent complete five-minute boundary. Training uses nonempty windows from the **14 days preceding the target range**. The campaign spike rule compares with the median count of its own prior nonempty windows. The model pools eligible campaign windows only within that workspace.

ml/quality_scoring.py fits 100 Isolation Forest trees with random_state 42 and automatic contamination threshold. Random splits tend to isolate unusual feature vectors closer to the tree root. A negative sklearn decision_function value triggers the anomaly contribution. Its magnitude is retained as evidence. This is an unsupervised outlier indicator. An unlabeled training baseline can include automation or unusual legitimate campaigns.

Default settings are in ml/quality_policy.json. Pass --policy path/to/overrides.json to override numeric settings. Each record stores the applied settings and rules version. Default contributions are:

| Signal | Default condition | Points |
|---|---|---|
| Minute burst | At least 60 clicks in a minute | 30 |
| Repeated visitor | At least 15 clicks from a single key | 25 |
| Rapid repeats | Median repeat gap at most 0.4 s and one key present at least 5 times | 20 |
| Bot-like UA / missing UA | Respective share at least 0.50 | 30 / 15 |
| Concentration | At least 30 clicks and any known dimension share at least 0.95 | 10 once, even across several dimensions |
| Campaign spike | At least 6 prior nonempty windows and at least 5 times their median count | 20 |
| Isolation Forest | Decision below zero | 25 |

Under 5 clicks yields unknown and a null score. Otherwise sum points and cap at 100. Scores below 25 are normal, 25 through 64 suspicious, and 65 or more likely automated. Rules record their IDs, severity, measured values, thresholds and points. With fewer than 32 eligible training windows or an unavailable model, the same rules still operate and the model status explains the missing contribution. Conversion share joins the ML feature list only after at least six eligible historical windows contain observed same-window conversions.

The model version includes algorithm revision, sklearn version and a digest of the selected feature matrix. Each assessment carries training boundaries, sample count, model status and decision when available. Retraining happens on each run. Rebuilding an old period can revise its result as late records appear or policies change. This prototype stores the latest assessment; immutable revisions and retained model artifacts would support historical audits.

## Persistence and availability

backend/db/phase3.sql adds traffic_assessments and a nullable click_events.assessment_id with a composite tenant/campaign foreign key. The unique key is workspace, campaign and window start. A transaction upserts window records and updates exactly the click IDs from extraction. A per-workspace advisory lock serializes worker runs. A click that arrives after extraction stays unassessed until another run includes it. Reprocess older periods explicitly after extended downtime or very late ingestion. An interrupted transaction rolls back its workspace changes. Database or process failures can require restarting the worker.

The worker shares PostgreSQL with the consumer and has no redirect-time RPC dependency. New or stopped workers leave clicks visible in raw analytics. Campaign reporting adds assessed and flagged counts to the reporting-period response; existing spend, conversion, revenue and raw click calculations retain their definitions. Daily metric snapshots remain activity snapshots. The older IP-based ml/anomaly_detector.py and personal anomaly endpoint are separate legacy facilities. Phase 1 stops writing raw IPs for new clicks, so that detector is unsuitable for current campaign scoring.

## Interpretation and next evidence

Shared networks, tracking protection, legitimate crawlers and popular launches can resemble bursts or repetition. A geographically targeted campaign may naturally have concentrated traffic. A changed IP or user agent can split one visitor across identifiers. Fixed window edges may split one burst. Counts and figures describe observed traffic covered by ingestion and assessment. No classifier probabilities, billing adjustments or blocking decisions follow from these labels.

For evaluation, collect consented, adjudicated window labels independently of these rules. Review both flagged and unflagged samples, including low-volume and high-volume campaigns. Estimate precision (correct flagged windows / all flagged windows) and recall (correct flagged windows / all genuinely automated windows) on a later time period. Specify whether evaluation weights windows or clicks. Choose thresholds against business review capacity and the cost of false positives; calibrating probabilities would require separate validation.
