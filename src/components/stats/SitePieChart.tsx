import React, { useEffect, useRef } from "react";
import { Chart } from "chart.js/auto";
import { formatDuration } from "../../shared/time";

const COLORS = [
  "#ef4444", "#3b82f6", "#10b981", "#f59e0b",
  "#8b5cf6", "#06b6d4", "#f97316", "#84cc16",
  "#ec4899", "#6366f1", "#14b8a6", "#a855f7"
];

interface SitePieChartProps {
  entries: [string, number][];
  totalMs: number;
  theme: "dark" | "light";
}

export const SitePieChart: React.FC<SitePieChartProps> = ({ entries, totalMs, theme }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);
  const lastThemeRef = useRef<string>(theme);

  useEffect(() => {
    if (!canvasRef.current) return;

    if (!entries.length) {
      if (chartRef.current) {
        chartRef.current.destroy();
        chartRef.current = null;
      }
      return;
    }

    if (chartRef.current && lastThemeRef.current === theme) {
      const chart = chartRef.current;
      chart.data.labels = entries.map(([host]) => host);
      chart.data.datasets[0].data = entries.map(([, ms]) => ms);
      chart.update("none");
      return;
    }

    if (chartRef.current) {
      chartRef.current.destroy();
      chartRef.current = null;
    }

    lastThemeRef.current = theme;

    const ctx = canvasRef.current.getContext("2d");
    if (!ctx) return;

    const isDark = theme === "dark";
    const cardBg = isDark ? "#2b1a1a" : "#ffffff";
    const tooltipBg = isDark ? "#1f1212" : "#2a1212";
    const tooltipBorder = isDark ? "#5a3333" : "#3f1d1d";

    chartRef.current = new Chart(ctx, {
      type: "doughnut",
      data: {
        labels: entries.map(([host]) => host),
        datasets: [
          {
            data: entries.map(([, ms]) => ms),
            backgroundColor: COLORS.slice(0, entries.length),
            borderColor: cardBg,
            borderWidth: 2,
            hoverOffset: 8
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        resizeDelay: 0,
        animation: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: tooltipBg,
            titleColor: "#fff7f3",
            bodyColor: "#fff7f3",
            borderColor: tooltipBorder,
            borderWidth: 1,
            padding: 10,
            cornerRadius: 8,
            callbacks: {
              label: (context) => {
                const ms = context.parsed;
                const pct = totalMs ? Math.round((ms / totalMs) * 100) : 0;
                return ` ${context.label}: ${formatDuration(ms)} (${pct}%)`;
              }
            }
          }
        }
      }
    });

    return () => {
      if (chartRef.current) {
        chartRef.current.destroy();
        chartRef.current = null;
      }
    };
  }, [entries, totalMs, theme]);

  if (!entries.length) {
    return <p className="empty-state">No site data for this range.</p>;
  }

  return (
    <div style={{ position: "relative", height: "200px" }}>
      <canvas ref={canvasRef} role="img" aria-label="Site breakdown chart" />
    </div>
  );
};
