"""Offline assessment of completed campaign windows materialized by the click consumer."""
import argparse
from collections import defaultdict
from datetime import datetime, timedelta, timezone
import json
import logging
from pathlib import Path
import random
import time
from uuid import UUID

from quality_scoring import assess, fit, load_policy

ROOT = Path(__file__).resolve().parent
QUERY = (ROOT / 'quality_features.sql').read_text()
WINDOW = timedelta(minutes=5)
HISTORY = timedelta(days=14)


def score_workspace(conn, workspace, start, end, policy):
    from psycopg2.extras import Json
    with conn, conn.cursor() as cur:
        cur.execute('SELECT pg_advisory_xact_lock(hashtextextended(%s, 3))', (workspace,))
        cur.execute(QUERY, dict(workspace=workspace,start=start-HISTORY,end=end,score_start=start))
        windows = cur.fetchall()
        history = [w for w in windows if w['bucket'] < start]
        forest, model = fit(history, policy)
        model.update(training_from=(start-HISTORY).isoformat(), training_before=start.isoformat())
        baselines = defaultdict(list)
        for w in history:
            baselines[w['campaign_id']].append(w['clicks'])
        written = 0
        for w in windows:
            if w['bucket'] < start:
                continue
            features = {k:v for k,v in w.items() if k not in ('campaign_id','bucket','click_ids')}
            score, label, signals, details = assess(features,baselines[w['campaign_id']],forest,model,policy)
            cur.execute('''INSERT INTO traffic_assessments
                (workspace_id,campaign_id,window_start,risk_score,classification,signals,features,model,policy)
                VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)
                ON CONFLICT(workspace_id,campaign_id,window_start) DO UPDATE SET
                risk_score=excluded.risk_score,classification=excluded.classification,signals=excluded.signals,
                features=excluded.features,model=excluded.model,policy=excluded.policy,assessed_at=now()
                RETURNING id''',(workspace,w['campaign_id'],w['bucket'],score,label,Json(signals),
                                 Json(features),Json(details),Json(dict(policy,version='rules-v1'))))
            assessment = cur.fetchone()['id']
            cur.execute('UPDATE click_events SET assessment_id=%s WHERE workspace_id=%s AND campaign_id=%s AND id=ANY(%s)',
                        (assessment,workspace,w['campaign_id'],w['click_ids']))
            written += 1
        logging.info('%s: %d assessed windows; model %s',workspace,written,model['status'])


def demo(policy):
    rng = random.Random(42)
    def sample():
        clicks=rng.randint(8,30)
        return dict(clicks=clicks, clicks_per_min=clicks/5, peak_per_min=rng.randint(4,8),
                    visitor_coverage=1, unique_ratio=rng.uniform(.6,1), max_repeats=3,
                    median_gap=rng.uniform(2,30),device_share=.65,country_share=.8,
                    referrer_share=.6,source_share=.5,missing_ua_share=0,bot_ua_share=0,converted_share=0)
    training=[sample() for _ in range(64)]
    forest, info=fit(training,policy)
    window=dict(sample(),clicks=300,clicks_per_min=60,peak_per_min=120,max_repeats=270,
                unique_ratio=.02,median_gap=.05,bot_ua_share=.8)
    score,label,signals,model=assess(window,[w['clicks'] for w in training],forest,info,policy)
    print(json.dumps(dict(dataset='synthetic demonstration only',score=score,classification=label,
                          signals=signals,model=model),indent=2))


def boundary(value):
    dt=datetime.fromisoformat(value.replace('Z','+00:00'))
    if dt.tzinfo is None or dt.timestamp()%300:
        raise argparse.ArgumentTypeError('Use a timezone-aware five-minute boundary')
    return dt.astimezone(timezone.utc)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--workspace',type=UUID)
    parser.add_argument('--from',dest='start',type=boundary)
    parser.add_argument('--to',dest='end',type=boundary)
    parser.add_argument('--watch',action='store_true')
    parser.add_argument('--demo',action='store_true')
    parser.add_argument('--policy',help='JSON file overriding the default thresholds')
    args=parser.parse_args()
    policy=load_policy(args.policy)
    if args.demo:
        demo(policy)
        return
    if bool(args.start)!=bool(args.end) or (args.start and (args.watch or args.start>=args.end)):
        parser.error('Supply both bounds for a one-time backfill')
    from dotenv import load_dotenv
    load_dotenv(ROOT.parent/'backend'/'.env')
    from db import get_connection
    while True:
        end=args.end or datetime.fromtimestamp(int(time.time())//300*300,timezone.utc)
        start=args.start or end-timedelta(days=1)
        if end>datetime.now(timezone.utc):
            parser.error('Only completed windows can be assessed')
        conn=get_connection()
        try:
            with conn, conn.cursor() as cur:
                cur.execute('SELECT id FROM workspaces WHERE (%s::uuid IS NULL OR id=%s::uuid)',
                            (str(args.workspace) if args.workspace else None,)*2)
                tenants=[r['id'] for r in cur.fetchall()]
            for workspace in tenants:
                score_workspace(conn,workspace,start,end,policy)
        finally:
            conn.close()
        if not args.watch:
            break
        time.sleep(WINDOW.total_seconds())


if __name__=='__main__':
    logging.basicConfig(level=logging.INFO)
    main()
