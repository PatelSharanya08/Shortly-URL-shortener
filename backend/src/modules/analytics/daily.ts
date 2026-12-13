import { pool } from '../../config/db';
import { one, rows } from '../business/store';
import { aggregateFields, calculate } from './metrics';
import { dates, inRange } from './report';

export async function rebuildDaily(workspace: string, from: string, to: string) {
  dates.parse({ from, to });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Serialize overlapping rebuilds for this workspace. Readers see the old
    // snapshot until the replacement commits; deleted spend disappears too.
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [workspace]);
    await client.query(
      'DELETE FROM campaign_daily_metrics WHERE workspace_id=$1 AND metric_date BETWEEN $2 AND $3',
      [workspace, from, to],
    );
    const result = await client.query(
      `INSERT INTO campaign_daily_metrics
    (workspace_id,campaign_id,metric_date,timezone,currency,clicks,paid_tagged_clicks,unique_visitors,conversions,attributed_conversions,purchases,attributed_purchases,conversion_value,revenue,attributed_revenue,spend)
    SELECT workspace_id,campaign_id,metric_date,timezone,reporting_currency,${aggregateFields}
    FROM (SELECT f.*,w.timezone,w.currency AS reporting_currency,coalesce(spend_date,(event_time AT TIME ZONE w.timezone)::date) metric_date
    FROM campaign_reporting_facts f JOIN workspaces w ON w.id=f.workspace_id
    WHERE f.workspace_id=$1 AND ${inRange('$2', '($3::date+1)')}) facts
    GROUP BY workspace_id,campaign_id,metric_date,timezone,reporting_currency`,
      [workspace, from, to],
    );
    await client.query('COMMIT');
    return result.rowCount;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
export async function dailySnapshot(workspace: string, campaign: string, from: string, to: string) {
  dates.parse({ from, to });
  await one('SELECT id FROM campaigns WHERE workspace_id=$1 AND id=$2', [workspace, campaign]);
  const result = await rows(
    'SELECT * FROM campaign_daily_metrics WHERE workspace_id=$1 AND campaign_id=$2 AND metric_date BETWEEN $3 AND $4 ORDER BY metric_date',
    [workspace, campaign, from, to],
  );
  return result.map((r) => ({
    date: r.metric_date,
    currency: r.currency,
    timezone: r.timezone,
    refreshedAt: r.refreshed_at,
    ...calculate(r),
  }));
}
