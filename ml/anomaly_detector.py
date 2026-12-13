"""
ML Traffic Anomaly Detection
=============================
Standalone batch job, run as a SEPARATE process (like consumer.ts) -- same
"independent process, coordinate only through shared state" pattern as the rest of
this project. This script shares no memory with the Node backend; it reads
click_events (populated by the Node Kafka consumer) and writes anomaly_scores
(read by Node's analytics API) -- Postgres is the coordination point, exactly like
Redis coordinates the app instances elsewhere in this project.

INTEGRATION WITH THE KAFKA PIPELINE (item 4 in the spec):
This script does NOT consume Kafka directly. It reads click_events, which is
ALREADY the materialized output of the Kafka pipeline (producer in the redirect
handler -> topic link.clicked -> Node consumer -> click_events table). Running a
second, independent Kafka consumer group here would duplicate that consumption
path for no benefit -- Postgres already has everything Kafka delivered, enriched,
and durable. If you later need SUB-MINUTE detection latency (score a burst while
it's still happening, not after the next batch run), that's the point where a
direct Kafka consumer in Python would earn its complexity; for a periodic
(e.g. 60s) scoring job, reading Postgres is simpler and just as correct.

FEATURES (per spec): clicks/minute, request frequency, inter-arrival time, unique
URLs -- all computed per SOURCE IP over the lookback window (see
feature_extraction.sql). Isolation Forest is unsupervised: it doesn't need
labeled "this IP was a bot" examples, it just isolates points that are easy to
separate from the bulk of the distribution in feature space -- which is exactly
what a bot's tight, rapid, repetitive click pattern looks like next to normal
human browsing.

MODEL LIFECYCLE (explicit trade-off): this script fits a FRESH IsolationForest on
every run, scored against that run's own lookback window, rather than persisting
one model trained on a long historical baseline. Fresh-fit-per-run assumes
anomalous IPs are a small minority WITHIN each run -- true for the "one bot among
many human visitors" case this is built to catch. It would NOT catch a
sustained, uniform bot flood that IS most of a given window's traffic (the model
would learn the flood as "normal" for that run). Upgrading to a persisted model
(train nightly on a known-clean baseline via joblib.dump, load it here instead of
re-fitting) is the natural next step if that failure mode matters for your
traffic; flagged here rather than silently built in, since it's a real scope
trade-off, not just an implementation detail.
"""

import time
import logging
from pathlib import Path

import pandas as pd
from sklearn.ensemble import IsolationForest

from db import get_connection

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("anomaly_detector")

FEATURE_QUERY = (Path(__file__).parent / "feature_extraction.sql").read_text()

FEATURES = ["clicks_per_min", "request_freq", "avg_interarrival_sec", "unique_urls"]

LOOKBACK_MINUTES = 60   # how far back to pull click_events for this run
RUN_INTERVAL_SECONDS = 60  # how often the __main__ loop re-scores


def extract_features(conn, lookback_minutes: int) -> pd.DataFrame:
    """Runs feature_extraction.sql and returns one row per IP with behavioral features."""
    with conn.cursor() as cur:
        cur.execute(FEATURE_QUERY % {"lookback_minutes": lookback_minutes})
        rows = cur.fetchall()
    df = pd.DataFrame(rows)
    if df.empty:
        return df

    # Postgres NUMERIC comes back as Decimal via psycopg2 -- cast to float before sklearn,
    # which expects plain numpy-compatible types.
    for col in FEATURES:
        df[col] = df[col].astype(float)

    # avg_interarrival_sec is NULL when an IP had exactly one click in the window (no gap
    # to measure) -- excluded by feature_extraction.sql's HAVING count(*) >= 2, so in
    # practice this is defensive, not load-bearing. Filled with the window's median rather
    # than 0, since 0 would itself look anomalous (an instant repeat click) and skew the
    # model toward flagging ordinary single-repeat visitors.
    df["avg_interarrival_sec"] = df["avg_interarrival_sec"].fillna(
        df["avg_interarrival_sec"].median()
    )
    return df


def score_anomalies(df: pd.DataFrame) -> pd.DataFrame:
    """Fits IsolationForest on this run's features and returns df with score columns added."""
    X = df[FEATURES]

    # contamination='auto' (Isolation Forest's own default threshold, per the original
    # paper) rather than a hand-picked fraction -- avoids hard-coding an assumption like
    # "5% of traffic is bots," which won't hold across different links/traffic levels.
    # n_estimators=100 is sklearn's own default; not tuned further since this is a first
    # working version, not a benchmarked production model.
    model = IsolationForest(n_estimators=100, contamination="auto", random_state=42)
    model.fit(X)

    # decision_function: higher = more normal, lower/negative = more anomalous.
    # predict(): -1 = anomaly, 1 = normal -- this IS the is_anomaly boolean, not a
    # separately-chosen threshold, so "anomalous" here means "IsolationForest's own
    # boundary," consistent and reproducible run to run for the same contamination setting.
    df = df.copy()
    df["anomaly_score"] = model.decision_function(X)
    df["is_anomaly"] = model.predict(X) == -1
    return df


def write_scores(conn, df: pd.DataFrame) -> int:
    """Writes one anomaly_scores row per IP scored this run. Returns rows written."""
    if df.empty:
        return 0
    with conn.cursor() as cur:
        for _, row in df.iterrows():
            cur.execute(
                """
                INSERT INTO anomaly_scores
                  (ip_address, window_start, window_end, clicks_per_min, request_freq,
                   avg_interarrival_sec, unique_urls, anomaly_score, is_anomaly)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    row["ip_address"],
                    row["window_start"],
                    row["window_end"],
                    row["clicks_per_min"],
                    row["request_freq"],
                    row["avg_interarrival_sec"],
                    int(row["unique_urls"]),
                    float(row["anomaly_score"]),
                    bool(row["is_anomaly"]),
                ),
            )
    conn.commit()
    return len(df)


def run_once() -> None:
    conn = get_connection()
    try:
        df = extract_features(conn, LOOKBACK_MINUTES)
        if df.empty:
            logger.info("No click events with >=2 clicks per IP in lookback window -- skipping run.")
            return

        scored = score_anomalies(df)
        written = write_scores(conn, scored)
        n_anomalies = int(scored["is_anomaly"].sum())
        logger.info(f"Scored {written} IPs, flagged {n_anomalies} as anomalous.")
    except Exception:
        conn.rollback()
        logger.exception("Anomaly detection run failed")
    finally:
        conn.close()


if __name__ == "__main__":
    logger.info(f"Starting anomaly detector, re-scoring every {RUN_INTERVAL_SECONDS}s.")
    while True:
        run_once()
        time.sleep(RUN_INTERVAL_SECONDS)