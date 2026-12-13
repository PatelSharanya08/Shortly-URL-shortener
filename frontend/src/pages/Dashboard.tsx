import { useEffect, useState } from 'react';
import {
  LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts';
import {
  fetchAnalyticsSummary, fetchAnalyticsTimeSeries, fetchAnomalies,
} from '../api/authClient';

interface SummaryData {
  totalClicks: number;
  devices: { deviceType: string; clicks: number }[];
  countries: { country: string; clicks: number }[];
  referrers: { referrer: string; clicks: number }[];
}
interface TimeSeriesPoint {
  bucket: string;
  clicks: number;
}
interface AnomalyRow {
  ipAddress: string;
  windowStart: string;
  clicksPerMin: number;
  uniqueUrls: number;
  anomalyScore: number;
}

// Chart colors reference the real CSS custom properties from index.css directly (not
// invented token names) -- recharts needs actual color strings, not CSS var() references,
// for SVG fill/stroke props in some browsers, so these are read from :root at module load.
const styles = getComputedStyle(document.documentElement);
const COLOR_STAMP = styles.getPropertyValue('--stamp').trim() || '#e3a72e';
const COLOR_ROUTE = styles.getPropertyValue('--route').trim() || '#5fcbd8';
const COLOR_MIST = styles.getPropertyValue('--mist').trim() || '#93a8c2';

/**
 * Top-level dashboard, mounted behind the login gate in App.tsx (only rendered once
 * useAuth().isAuthenticated is true). Every fetch here goes through authedFetch (via
 * authClient.ts), so an expired token triggers the global 401 event (see authedFetch.ts)
 * and the user is dropped back to the login screen automatically, rather than this
 * component needing its own 401 handling.
 */
export function Dashboard() {
  const [summary, setSummary] = useState<SummaryData | null>(null);
  const [series, setSeries] = useState<TimeSeriesPoint[]>([]);
  const [anomalies, setAnomalies] = useState<AnomalyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        setLoading(true);
        const [summaryRes, timeSeriesRes, anomaliesRes] = await Promise.all([
          fetchAnalyticsSummary(),
          fetchAnalyticsTimeSeries('day'),
          fetchAnomalies(20),
        ]);
        if (cancelled) return;
        setSummary(summaryRes);
        setSeries(timeSeriesRes.series);
        setAnomalies(anomaliesRes.anomalies);
        setError(null);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load dashboard');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) return <p className="dashboard-status">Loading dashboard…</p>;
  if (error) return <p className="dashboard-status dashboard-status-error">{error}</p>;
  if (!summary) return null;

  return (
    <div className="dashboard">
      <h1 className="dashboard-title">Analytics</h1>
      <p className="dashboard-total">{summary.totalClicks} total clicks</p>

      <section className="dashboard-chart-card">
        <h3>Clicks over time</h3>
        <ResponsiveContainer width="100%" height={220}>
          <LineChart data={series}>
            <CartesianGrid strokeDasharray="3 3" stroke={COLOR_MIST} strokeOpacity={0.2} />
            <XAxis dataKey="bucket" tick={{ fontSize: 11, fill: COLOR_MIST }} />
            <YAxis tick={{ fontSize: 11, fill: COLOR_MIST }} />
            <Tooltip />
            <Line type="monotone" dataKey="clicks" stroke={COLOR_STAMP} strokeWidth={2} dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </section>

      <div className="dashboard-grid">
        <section className="dashboard-chart-card">
          <h3>By device</h3>
          <ResponsiveContainer width="100%" height={180}>
            <BarChart data={summary.devices}>
              <XAxis dataKey="deviceType" tick={{ fontSize: 11, fill: COLOR_MIST }} />
              <YAxis tick={{ fontSize: 11, fill: COLOR_MIST }} />
              <Tooltip />
              <Bar dataKey="clicks" fill={COLOR_ROUTE} />
            </BarChart>
          </ResponsiveContainer>
        </section>

        <section className="dashboard-chart-card">
          <h3>By country</h3>
          <ResponsiveContainer width="100%" height={180}>
            <BarChart data={summary.countries}>
              <XAxis dataKey="country" tick={{ fontSize: 11, fill: COLOR_MIST }} />
              <YAxis tick={{ fontSize: 11, fill: COLOR_MIST }} />
              <Tooltip />
              <Bar dataKey="clicks" fill={COLOR_ROUTE} />
            </BarChart>
          </ResponsiveContainer>
        </section>

        <section className="dashboard-chart-card">
          <h3>By referrer</h3>
          <ResponsiveContainer width="100%" height={180}>
            <BarChart data={summary.referrers}>
              <XAxis dataKey="referrer" tick={{ fontSize: 11, fill: COLOR_MIST }} />
              <YAxis tick={{ fontSize: 11, fill: COLOR_MIST }} />
              <Tooltip />
              <Bar dataKey="clicks" fill={COLOR_ROUTE} />
            </BarChart>
          </ResponsiveContainer>
        </section>
      </div>

      <section className="dashboard-chart-card dashboard-anomalies">
        <h3>Suspicious traffic</h3>
        {anomalies.length === 0 ? (
          <p>No anomalies detected in your recent traffic.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>IP</th><th>Window start</th><th>Clicks/min</th><th>Unique URLs hit</th><th>Score</th>
              </tr>
            </thead>
            <tbody>
              {anomalies.map((a) => (
                <tr key={`${a.ipAddress}-${a.windowStart}`}>
                  <td>{a.ipAddress}</td>
                  <td>{new Date(a.windowStart).toLocaleString()}</td>
                  <td>{a.clicksPerMin.toFixed(1)}</td>
                  <td>{a.uniqueUrls}</td>
                  <td>{a.anomalyScore.toFixed(3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}