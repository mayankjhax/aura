import React, { useState, useMemo } from "react";
import type { UsageData, PathUsageData } from "../../shared/types";
import { formatDuration, todayKey, getPeriodStart, toDateKey, getSevenDateKeys, formatWeekRangeLabel } from "../../shared/time";
import { splitUsageKey } from "../../shared/patterns";
import { DailyUsageChart } from "./DailyUsageChart";
import { SitePieChart } from "./SitePieChart";
import { Icon } from "../common/Icon";

interface StatsPanelProps {
  usage: UsageData;
  pathUsage: PathUsageData;
  theme: "dark" | "light";
}

export const StatsPanel: React.FC<StatsPanelProps> = ({ usage, pathUsage, theme }) => {
  const [range, setRange] = useState<string>("today");
  const [customStart, setCustomStart] = useState<string>(todayKey());
  const [customEnd, setCustomEnd] = useState<string>(todayKey());
  const [weekOffset, setWeekOffset] = useState<number>(0);
  const [expandedHosts, setExpandedHosts] = useState<Record<string, boolean>>({});
  const [showRawData, setShowRawData] = useState<boolean>(false);
  const [rawDataContent, setRawDataContent] = useState<string>("");

  const weekDays = getSevenDateKeys(weekOffset);

  // Compute date range keys
  const dateKeys = useMemo(() => {
    const today = new Date();
    const todayStr = todayKey(today);

    if (range === "today") return [todayStr];

    if (range === "yesterday") {
      const y = new Date(today);
      y.setDate(y.getDate() - 1);
      return [toDateKey(y)];
    }

    if (range === "this-week") {
      const startKey = getPeriodStart("weekly", today);
      return Object.keys(usage).filter((k) => k >= startKey && k <= todayStr);
    }

    if (range === "last-7-days") {
      const start = new Date(today);
      start.setDate(start.getDate() - 6);
      const startKey = toDateKey(start);
      return Object.keys(usage).filter((k) => k >= startKey && k <= todayStr);
    }

    if (range === "this-month") {
      const startKey = getPeriodStart("monthly", today);
      return Object.keys(usage).filter((k) => k >= startKey && k <= todayStr);
    }

    if (range === "custom") {
      return Object.keys(usage).filter((k) => k >= customStart && k <= customEnd);
    }

    return [todayStr];
  }, [range, customStart, customEnd, usage]);

  // Aggregate host usage for the range
  const { hostTotals, totalMs, topSites } = useMemo(() => {
    const totals: Record<string, number> = {};
    let total = 0;

    dateKeys.forEach((d) => {
      const dayData = usage[d] || {};
      Object.entries(dayData).forEach(([host, ms]) => {
        totals[host] = (totals[host] || 0) + ms;
        total += ms;
      });
    });

    const sorted = Object.entries(totals).sort((a, b) => b[1] - a[1]);
    return { hostTotals: totals, totalMs: total, topSites: sorted };
  }, [dateKeys, usage]);

  // Paths by host
  const pathsByHost = useMemo(() => {
    const result: Record<string, Record<string, number>> = {};
    dateKeys.forEach((d) => {
      const dayData = pathUsage[d] || {};
      Object.entries(dayData).forEach(([key, ms]) => {
        const { host, path } = splitUsageKey(key);
        if (!path) return;
        if (!result[host]) result[host] = {};
        result[host][path] = (result[host][path] || 0) + ms;
      });
    });
    return result;
  }, [dateKeys, pathUsage]);

  const toggleHostExpand = (host: string) => {
    setExpandedHosts((prev) => ({
      ...prev,
      [host]: !prev[host]
    }));
  };

  const handleToggleRawData = async () => {
    if (showRawData) {
      setShowRawData(false);
      return;
    }
    if (typeof chrome !== "undefined" && chrome.storage?.local) {
      const all = await chrome.storage.local.get(null);
      setRawDataContent(JSON.stringify(all, null, 2));
    } else {
      const all: Record<string, unknown> = {};
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k) {
          try {
            all[k] = JSON.parse(localStorage.getItem(k) || "");
          } catch {
            all[k] = localStorage.getItem(k);
          }
        }
      }
      setRawDataContent(JSON.stringify(all, null, 2));
    }
    setShowRawData(true);
  };

  const pieEntries = topSites.slice(0, 8);

  return (
    <section className="panel usage-panel">
      <div className="panel-heading">
        <div>
          <h2>Browsing usage</h2>
          <p>Tracked time per site and full browsing history.</p>
        </div>
      </div>

      <div className="split-fields" style={{ marginBottom: "1rem" }}>
        <label>
          Date range
          <select
            id="usageRange"
            value={range}
            onChange={(e) => setRange(e.target.value)}
            aria-label="Date range"
          >
            <option value="today">Today</option>
            <option value="yesterday">Yesterday</option>
            <option value="this-week">This week</option>
            <option value="last-7-days">Last 7 days</option>
            <option value="this-month">This month</option>
            <option value="custom">Custom range</option>
          </select>
        </label>
        {range === "custom" && (
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <label style={{ flex: 1 }}>
              Start
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                aria-label="Start date"
              />
            </label>
            <label style={{ flex: 1 }}>
              End
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                aria-label="End date"
              />
            </label>
          </div>
        )}
      </div>

      <div className="stats-summary-grid">
        <div className="stats-summary-card">
          <span>Total active time</span>
          <strong>{formatDuration(totalMs)}</strong>
        </div>
        <div className="stats-summary-card">
          <span>Top site</span>
          <strong>{topSites.length ? topSites[0][0] : "—"}</strong>
        </div>
        <div className="stats-summary-card">
          <span>Unique domains</span>
          <strong>{topSites.length}</strong>
        </div>
      </div>

      <div className="stats-charts-grid">
        <div className="focus-graph" style={{ height: "220px", minWidth: 0 }}>
          <div className="focus-stats-header" style={{ marginBottom: "0.4rem" }}>
            <span style={{ fontSize: "12px", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase" }}>
              Daily Screen Time
            </span>
            <div className="week-nav">
              <button
                type="button"
                className="week-nav-btn"
                title="Previous week"
                onClick={() => setWeekOffset(weekOffset + 1)}
              >
                <Icon name="chevron_left" />
              </button>
              <span className="week-nav-label">{formatWeekRangeLabel(weekDays, weekOffset)}</span>
              <button
                type="button"
                className="week-nav-btn"
                title="Next week"
                disabled={weekOffset === 0}
                onClick={() => setWeekOffset(Math.max(0, weekOffset - 1))}
              >
                <Icon name="chevron_right" />
              </button>
            </div>
          </div>
          <DailyUsageChart usage={usage} weekOffset={weekOffset} theme={theme} />
        </div>

        {topSites.length > 0 && (
          <div style={{ background: "color-mix(in srgb, var(--card) 95%, transparent)", border: "1px solid var(--line)", borderRadius: "10px", padding: "0.75rem", minWidth: 0 }}>
            <span style={{ fontSize: "12px", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", display: "block", marginBottom: "0.5rem" }}>
              Top Sites Share
            </span>
            <SitePieChart entries={pieEntries} totalMs={totalMs} theme={theme} />
          </div>
        )}
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Site</th>
              <th>Time</th>
              <th>%</th>
            </tr>
          </thead>
          <tbody>
            {topSites.length === 0 ? (
              <tr>
                <td colSpan={3} style={{ textAlign: "center", color: "var(--muted)", padding: "1.5rem" }}>
                  No browsing activity recorded for this period.
                </td>
              </tr>
            ) : (
              topSites.map(([host, ms]) => {
                const pct = totalMs ? Math.round((ms / totalMs) * 100) : 0;
                const paths = pathsByHost[host];
                const hasPaths = paths && Object.keys(paths).length > 0;
                const isExpanded = Boolean(expandedHosts[host]);

                return (
                  <React.Fragment key={host}>
                    <tr
                      style={{ cursor: hasPaths ? "pointer" : "default" }}
                      onClick={() => hasPaths && toggleHostExpand(host)}
                    >
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                          {hasPaths && (
                            <Icon
                              name={isExpanded ? "expand_more" : "chevron_right"}
                              style={{ fontSize: "16px", color: "var(--muted)" }}
                            />
                          )}
                          <span>{host}</span>
                        </div>
                      </td>
                      <td>{formatDuration(ms)}</td>
                      <td>{pct}%</td>
                    </tr>
                    {isExpanded && hasPaths && (
                      <tr>
                        <td colSpan={3} style={{ padding: "0 0.75rem 0.6rem 2rem" }}>
                          <div className="path-usage-list">
                            {Object.entries(paths)
                              .sort((a, b) => b[1] - a[1])
                              .map(([p, pMs]) => (
                                <div key={p} className="path-usage-item">
                                  <span>{p}</span>
                                  <span>{formatDuration(pMs)}</span>
                                </div>
                              ))}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div style={{ marginTop: "1rem" }}>
        <button type="button" className="secondary-button" onClick={handleToggleRawData}>
          {showRawData ? "Hide raw data" : "Show raw data"}
        </button>
      </div>

      {showRawData && <pre className="raw-data">{rawDataContent}</pre>}
    </section>
  );
};
