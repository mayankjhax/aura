import React, { useEffect, useRef } from "react";
import { Chart } from "chart.js/auto";
import { formatDuration, getSevenDateKeys } from "../../shared/time";
import type { FocusUsageData } from "../../shared/types";

interface FocusChartProps {
  focusUsage: FocusUsageData;
  weekOffset: number;
  theme: "dark" | "light";
}

export const FocusChart: React.FC<FocusChartProps> = ({
  focusUsage,
  weekOffset,
  theme
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);
  const lastThemeRef = useRef<string>(theme);

  useEffect(() => {
    if (!canvasRef.current) return;

    const days = getSevenDateKeys(weekOffset);
    const values = days.map((day) => focusUsage[day] || 0);

    const labels = days.map((day) => {
      const parts = day.split("-");
      const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
      return d.toLocaleDateString("en-US", { weekday: "short" });
    });

    const isDark = theme === "dark";
    const primaryColor = isDark ? "#ef9a9a" : "#7f1d1d";
    const textColor = isDark ? "#d4bbb4" : "#765d5d";
    const gridColor = isDark ? "rgba(90, 51, 51, 0.45)" : "rgba(234, 215, 208, 0.65)";
    const cardBg = isDark ? "#2b1a1a" : "#ffffff";
    const tooltipBg = isDark ? "#1f1212" : "#2a1212";
    const tooltipBorder = isDark ? "#5a3333" : "#3f1d1d";

    // Fast update existing chart: zero re-render delay, zero replayed animation
    if (chartRef.current && lastThemeRef.current === theme) {
      const chart = chartRef.current;
      chart.data.labels = labels;
      chart.data.datasets[0].data = values;
      if (chart.options.scales?.y) {
        chart.options.scales.y.suggestedMax = Math.max(...values, 60000);
      }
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

    chartRef.current = new Chart(ctx, {
      type: "line",
      data: {
        labels,
        datasets: [
          {
            label: "Focus time",
            data: values,
            borderColor: primaryColor,
            borderWidth: 2.5,
            tension: 0.35,
            fill: true,
            backgroundColor: (context) => {
              const chartArea = context.chart.chartArea;
              if (!chartArea) return "transparent";
              const gradient = context.chart.ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
              gradient.addColorStop(0, isDark ? "rgba(239, 154, 154, 0.35)" : "rgba(127, 29, 29, 0.35)");
              gradient.addColorStop(1, isDark ? "rgba(239, 154, 154, 0.01)" : "rgba(127, 29, 29, 0.01)");
              return gradient;
            },
            pointBackgroundColor: cardBg,
            pointBorderColor: primaryColor,
            pointBorderWidth: 2,
            pointRadius: 4,
            pointHoverRadius: 6,
            pointHoverBackgroundColor: primaryColor,
            pointHoverBorderColor: cardBg,
            pointHoverBorderWidth: 2
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        resizeDelay: 0,
        animation: false,
        interaction: {
          mode: "index",
          intersect: false
        },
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
            displayColors: false,
            callbacks: {
              title: (items) => {
                if (!items.length) return "";
                const idx = items[0].dataIndex;
                const day = days[idx];
                const [yr, mo, da] = day.split("-").map(Number);
                const dateObj = new Date(yr, mo - 1, da);
                const monthShort = dateObj.toLocaleDateString("en-US", { month: "short" });
                const isToday = weekOffset === 0 && idx === days.length - 1;
                const weekday = isToday ? "Today" : dateObj.toLocaleDateString("en-US", { weekday: "long" });
                return `${weekday} (${da} ${monthShort})`;
              },
              label: (context) => `Focus time: ${formatDuration(context.parsed.y || 0)}`
            }
          }
        },
        scales: {
          x: {
            grid: {
              display: false
            },
            ticks: {
              color: textColor,
              font: {
                size: 11,
                weight: 600
              }
            }
          },
          y: {
            suggestedMin: 0,
            suggestedMax: Math.max(...values, 60000),
            grid: {
              color: gridColor
            },
            ticks: {
              color: textColor,
              font: {
                size: 11
              },
              callback: (value) => formatDuration(Number(value))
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
  }, [focusUsage, weekOffset, theme]);

  return (
    <div style={{ position: "relative", width: "100%", height: "100%", minHeight: 0 }}>
      <canvas ref={canvasRef} role="img" aria-label="Focus time this week chart" />
    </div>
  );
};
