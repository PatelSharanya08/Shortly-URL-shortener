import { campaignReport } from '../analytics/report';
import { metricNames, Metrics } from '../analytics/metrics';
import { trafficQualityReport } from '../quality/routes';
import { rows } from '../business/store';
import { z } from 'zod';

export const names = [
  'get_campaign_metrics',
  'compare_campaign_periods',
  'get_traffic_quality',
  'analyze_conversion_funnel',
  'get_channel_performance',
  'get_device_performance',
  'detect_metric_anomalies',
  'get_campaign_changes',
] as const;
export const toolName = z.enum(names);
export type Scope = { workspace: string; campaign?: string; from: string; to: string };
type Segment = { id: string | null; label: string } & Metrics;
function segments(current: Segment[], previous: Segment[]) {
  const prev = new Map(previous.map((r) => [r.id, r]));
  const now = new Map(current.map((r) => [r.id, r]));
  const top = (items: Segment[]) =>
    [...items].sort((a, b) => (b.clicks ?? 0) - (a.clicks ?? 0)).slice(0, 5);
  return [...new Set([...top(current), ...top(previous)].map((r) => r.id))].map((id) => {
    const values = (r?: Segment) =>
      r ? { clicks: r.clicks, conversions: r.conversions, conversionRate: r.conversionRate } : null;
    return {
      id,
      label: now.get(id)?.label ?? prev.get(id)?.label,
      current: values(now.get(id)),
      previous: values(prev.get(id)),
    };
  });
}
export function analyticalTools(s: Scope) {
  const { workspace, ...filter } = s;
  let current: ReturnType<typeof campaignReport> | undefined,
    prior: ReturnType<typeof campaignReport> | undefined;
  async function report() {
    try {
      return await (current ??= campaignReport(workspace, filter));
    } catch (e) {
      current = undefined;
      throw e;
    }
  }
  async function priorReport() {
    const r = await report();
    try {
      return await (prior ??= campaignReport(workspace, { ...filter, ...r.previousPeriod }));
    } catch (e) {
      prior = undefined;
      throw e;
    }
  }
  return async (name: (typeof names)[number]) => {
    if (name === 'get_campaign_changes') {
      const changes = await rows(
        `SELECT h.campaign_id,c.name,h.changed_at,h.changes FROM campaign_change_history h
      JOIN campaigns c ON c.id=h.campaign_id JOIN workspaces w ON w.id=h.workspace_id
      WHERE h.workspace_id=$1 AND ($2::uuid IS NULL OR h.campaign_id=$2)
      AND h.changed_at>=($3::date::timestamp AT TIME ZONE w.timezone)
      AND h.changed_at<(($4::date+1)::timestamp AT TIME ZONE w.timezone)
      ORDER BY h.changed_at DESC,h.id DESC LIMIT 20`,
        [workspace, s.campaign, s.from, s.to],
      );
      return {
        changes,
        coverage: 'Tracked field edits only, beginning with the Phase 4 migration.',
      };
    }
    if (name === 'get_traffic_quality') {
      const q = await trafficQualityReport(workspace, filter);
      return {
        totals: q.totals,
        sources: q.groups
          .filter((g) => g.dimension === 'source')
          .slice(0, 8)
          .map((g) => ({
            source: g.title ?? 'Unspecified',
            clicks: g.clicks,
            assessed: g.assessed,
            flagged: g.flagged,
          })),
        windows: q.assessments
          .slice(0, 3)
          .map((a) => ({
            id: a.id,
            campaign: a.campaign,
            start: a.window_start,
            classification: a.classification,
            score: a.risk_score,
            rules: a.signals.map((v: { rule: string }) => v.rule),
          })),
      };
    }
    const r = await report();
    switch (name) {
      case 'get_campaign_metrics':
        return {
          period: r.period,
          previousPeriod: r.previousPeriod,
          timezone: r.timezone,
          currency: r.currency,
          metrics: r.current,
          coverage: r.trafficQuality,
          highestCPA: [...r.breakdowns.campaign]
            .filter((c) => c.cpa !== null)
            .sort((a, b) => b.cpa! - a.cpa!)
            .slice(0, 5)
            .map((c) => ({
              id: c.id,
              label: c.label,
              cpa: c.cpa,
              spend: c.spend,
              attributedPurchases: c.attributedPurchases,
            })),
        };
      case 'compare_campaign_periods':
        return {
          current: r.current,
          previous: r.previous,
          changePercent: r.changePercent,
          period: r.period,
          previousPeriod: r.previousPeriod,
        };
      case 'detect_metric_anomalies':
        return {
          thresholdPercent: 25,
          indicators: metricNames
            .filter((key) => r.changePercent[key] != null && Math.abs(r.changePercent[key]!) >= 25)
            .map((metric) => ({
              metric,
              changePercent: r.changePercent[metric],
              current: r.current[metric],
              previous: r.previous[metric],
            })),
        };
      case 'analyze_conversion_funnel': {
        const stages = (m: Metrics) => ({
          clicks: m.clicks,
          conversions: m.conversions,
          attributedConversions: m.attributedConversions,
          purchases: m.purchases,
          attributedPurchases: m.attributedPurchases,
          conversionRate: m.conversionRate,
        });
        return {
          current: stages(r.current),
          previous: stages(r.previous),
          coverage:
            'Period activity counts. Landing, checkout and user-level stage transitions are unavailable.',
        };
      }
      case 'get_channel_performance': {
        const p = await priorReport();
        return {
          channels: segments(r.breakdowns.channel, p.breakdowns.channel),
          sources: segments(r.breakdowns.source, p.breakdowns.source),
        };
      }
      case 'get_device_performance':
        return { devices: segments(r.breakdowns.device, (await priorReport()).breakdowns.device) };
    }
  };
}
