import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import ReactApexChart from "react-apexcharts";
import type { ApexOptions } from "apexcharts";
import { Activity, Award, Clock, TrendingUp } from "lucide-react";
import Keyboard from "../components/Keyboard";
import MouseUsageVisual from "../components/MouseUsageVisual";
import type {
  KeyboardLifetimeStats,
  KeyCount,
  MouseLifetimeStats,
  SessionSnapshot,
  TrackerKind,
} from "../types";

const HEATMAP_RANGES = [7, 30, 90, 365];

function formatHour(hour: number) {
  if (hour === 0) return "12 AM";
  if (hour < 12) return `${hour} AM`;
  if (hour === 12) return "12 PM";
  return `${hour - 12} PM`;
}

function MouseStatsView({ stats }: { stats: MouseLifetimeStats }) {
  const leftClicks = Math.round((stats.left_pct / 100) * stats.total_clicks);
  const rightClicks = Math.round((stats.right_pct / 100) * stats.total_clicks);
  const middleClicks = Math.round((stats.middle_pct / 100) * stats.total_clicks);
  const backClicks = Math.round((stats.back_pct / 100) * stats.total_clicks);
  const forwardClicks = Math.max(
    0,
    stats.total_clicks - leftClicks - rightClicks - middleClicks - backClicks,
  );
  const pieOptions: ApexOptions = {
    chart: { type: "donut", background: "transparent" },
    colors: ["#3b82f6", "#f43f5e", "#a855f7", "#f59e0b", "#14b8a6"],
    labels: ["Left Click", "Right Click", "Middle Click", "Back Button", "Forward Button"],
    legend: { position: "bottom", labels: { colors: "#8899bb" } },
    stroke: { width: 0 },
    plotOptions: {
      pie: {
        donut: {
          size: "65%",
          labels: {
            show: true,
            total: {
              show: true,
              label: "Total",
              color: "#8899bb",
              formatter: () => stats.total_clicks.toLocaleString(),
            },
          },
        },
      },
    },
    tooltip: {
      theme: "dark",
      y: { formatter: (value) => `${value.toFixed(1)}%` },
    },
    dataLabels: {
      enabled: true,
      formatter: (value: number) => `${value.toFixed(1)}%`,
      style: { fontSize: "11px" },
    },
  };

  const hourlyOptions: ApexOptions = {
    chart: { type: "bar", background: "transparent", toolbar: { show: false } },
    colors: ["#3b82f6"],
    xaxis: {
      categories: Array.from({ length: 24 }, (_, index) =>
        index % 6 === 0 ? formatHour(index) : "",
      ),
      labels: { style: { colors: "#4a5a80", fontSize: "10px" } },
      axisBorder: { color: "#1e2d52" },
      axisTicks: { color: "#1e2d52" },
    },
    yaxis: {
      labels: {
        style: { colors: "#4a5a80", fontSize: "10px" },
        formatter: (value) =>
          value >= 1000 ? `${(value / 1000).toFixed(0)}k` : `${value}`,
      },
    },
    grid: { borderColor: "#1e2d52", strokeDashArray: 4 },
    plotOptions: {
      bar: {
        borderRadius: 3,
        columnWidth: "75%",
        colors: {
          ranges: [
            {
              from: Math.max(...stats.hourly_distribution) * 0.8,
              to: Math.max(...stats.hourly_distribution),
              color: "#f43f5e",
            },
          ],
        },
      },
    },
    tooltip: {
      theme: "dark",
      x: {
        formatter: (_, opts?: { dataPointIndex: number }) =>
          formatHour(opts?.dataPointIndex ?? 0),
      },
    },
    dataLabels: { enabled: false },
  };

  return (
    <>
      <div className="metric-grid metric-grid-4">
        {[
          {
            label: "Lifetime Clicks",
            value: stats.total_clicks,
            icon: <Activity size={16} />,
            color: "var(--accent)",
          },
          {
            label: "Days Tracked",
            value: stats.total_days,
            icon: <Award size={16} />,
            color: "#22c55e",
          },
          {
            label: "Avg / Day",
            value: Math.round(stats.avg_per_day),
            icon: <TrendingUp size={16} />,
            color: "#a855f7",
          },
          {
            label: "Avg / Hour",
            value: Math.round(stats.avg_per_hour),
            icon: <Clock size={16} />,
            color: "#f43f5e",
          },
        ].map((item) => (
          <div key={item.label} className="card-glow p-5">
            <div
              className="flex items-center gap-2 mb-3"
              style={{ color: "var(--text-3)" }}
            >
              {item.icon}
              <span className="text-xs uppercase tracking-wider">
                {item.label}
              </span>
            </div>
            <div
              className="mono text-3xl font-bold"
              style={{ color: item.color }}
            >
              {item.value.toLocaleString()}
            </div>
          </div>
        ))}
      </div>

      <div className="stats-mouse-main">
        <MouseUsageVisual
          left={leftClicks}
          right={rightClicks}
          middle={middleClicks}
          back={backClicks}
          forward={forwardClicks}
          title="Lifetime Mouse Map"
          subtitle="Button usage across all tracked history"
        />

        <div className="card p-5">
          <div className="text-sm font-semibold mb-1">Button Distribution</div>
          <div className="text-xs mb-4" style={{ color: "var(--text-3)" }}>
            Lifetime percentage breakdown
          </div>
          <ReactApexChart
            options={pieOptions}
            series={[
              stats.left_pct,
              stats.right_pct,
              stats.middle_pct,
              stats.back_pct,
              stats.forward_pct,
            ].map((value) => parseFloat(value.toFixed(2)))}
            type="donut"
            height={260}
          />
        </div>

        <div className="card p-5 stats-wide-panel">
          <div className="text-sm font-semibold mb-1">
            Hourly Activity Pattern
          </div>
          <div className="text-xs mb-4" style={{ color: "var(--text-3)" }}>
            Peak hour:{" "}
            <span style={{ color: "#f43f5e" }}>
              {formatHour(stats.peak_hour)}
            </span>
          </div>
          <ReactApexChart
            options={hourlyOptions}
            series={[{ name: "Clicks", data: stats.hourly_distribution }]}
            type="bar"
            height={280}
          />
        </div>
      </div>
    </>
  );
}

function KeyboardStatsView({
  stats,
  heatmap,
  heatmapRange,
  onRangeChange,
  activeKeys,
}: {
  stats: KeyboardLifetimeStats;
  heatmap: KeyCount[];
  heatmapRange: number;
  onRangeChange: (range: number) => void;
  activeKeys: string[];
}) {
  const hourlyOptions: ApexOptions = {
    chart: { type: "bar", background: "transparent", toolbar: { show: false } },
    colors: ["#3b82f6"],
    xaxis: {
      categories: Array.from({ length: 24 }, (_, index) =>
        index % 6 === 0 ? formatHour(index) : "",
      ),
      labels: { style: { colors: "#4a5a80", fontSize: "10px" } },
      axisBorder: { color: "#1e2d52" },
      axisTicks: { color: "#1e2d52" },
    },
    yaxis: {
      labels: {
        style: { colors: "#4a5a80", fontSize: "10px" },
        formatter: (value) =>
          value >= 1000 ? `${(value / 1000).toFixed(0)}k` : `${value}`,
      },
    },
    grid: { borderColor: "#1e2d52", strokeDashArray: 4 },
    plotOptions: { bar: { borderRadius: 3, columnWidth: "75%" } },
    tooltip: {
      theme: "dark",
      x: {
        formatter: (_, opts?: { dataPointIndex: number }) =>
          formatHour(opts?.dataPointIndex ?? 0),
      },
    },
    dataLabels: { enabled: false },
  };

  const topKeyOptions: ApexOptions = {
    chart: { type: "bar", background: "transparent", toolbar: { show: false } },
    colors: ["#22c55e"],
    xaxis: {
      categories: stats.top_keys.map((entry) => entry.key),
      labels: { style: { colors: "#4a5a80", fontSize: "10px" } },
      axisBorder: { color: "#1e2d52" },
      axisTicks: { color: "#1e2d52" },
    },
    yaxis: { labels: { style: { colors: "#4a5a80", fontSize: "10px" } } },
    grid: { borderColor: "#1e2d52", strokeDashArray: 4 },
    plotOptions: { bar: { borderRadius: 3, horizontal: true } },
    dataLabels: { enabled: false },
    tooltip: { theme: "dark" },
  };

  return (
    <>
      <div className="metric-grid metric-grid-4">
        {[
          {
            label: "Today",
            value: stats.today_keys,
            icon: <Clock size={16} />,
            color: "#f59e0b",
          },
          {
            label: "Yesterday",
            value: stats.yesterday_keys,
            icon: <Clock size={16} />,
            color: "#22c55e",
          },
          {
            label: "Lifetime Keystrokes",
            value: stats.total_keys,
            icon: <Activity size={16} />,
            color: "var(--accent)",
          },
          {
            label: "Days Tracked",
            value: stats.total_days,
            icon: <Award size={16} />,
            color: "#a855f7",
          },
        ].map((item) => (
          <div key={item.label} className="card-glow p-5">
            <div
              className="flex items-center gap-2 mb-3"
              style={{ color: "var(--text-3)" }}
            >
              {item.icon}
              <span className="text-xs uppercase tracking-wider">
                {item.label}
              </span>
            </div>
            <div
              className="mono text-3xl font-bold"
              style={{ color: item.color }}
            >
              {item.value.toLocaleString()}
            </div>
          </div>
        ))}
      </div>

      <div className="stats-keyboard-main">
        <div className="keyboard-heatmap-pane">
          <div className="flex items-center justify-between mb-3">
            <div>
              <div className="text-sm font-semibold">Keyboard Heatmap</div>
              <div className="text-xs mt-1" style={{ color: "var(--text-3)" }}>
                Most-used keys across the selected time range
              </div>
            </div>
            <div
              className="flex rounded-lg overflow-hidden"
              style={{ border: "1px solid var(--border)" }}
            >
              {HEATMAP_RANGES.map((range) => (
                <button
                  key={range}
                  onClick={() => onRangeChange(range)}
                  className="px-3 py-2 text-xs font-medium transition-colors"
                  style={{
                    background:
                      heatmapRange === range
                        ? "var(--bg-card2)"
                        : "transparent",
                    color:
                      heatmapRange === range
                        ? "var(--text-1)"
                        : "var(--text-2)",
                  }}
                >
                  {range}d
                </button>
              ))}
            </div>
          </div>
          <Keyboard keys={heatmap} activeKeys={activeKeys} />
        </div>

        <div className="card p-5">
          <div className="text-sm font-semibold mb-1">Hourly Pattern</div>
          <div className="text-xs mb-4" style={{ color: "var(--text-3)" }}>
            Peak hour:{" "}
            <span style={{ color: "#f43f5e" }}>
              {formatHour(stats.peak_hour)}
            </span>
          </div>
          <ReactApexChart
            options={hourlyOptions}
            series={[{ name: "Keystrokes", data: stats.hourly_distribution }]}
            type="bar"
            height={280}
          />
        </div>
      </div>

      <div className="stats-split-grid">
        <div className="card p-5">
          <div className="text-sm font-semibold mb-1">Top Keys</div>
          <div className="text-xs mb-4" style={{ color: "var(--text-3)" }}>
            Lifetime leaders
          </div>
          <ReactApexChart
            options={topKeyOptions}
            series={[
              {
                name: "Count",
                data: stats.top_keys.map((entry) => entry.count),
              },
            ]}
            type="bar"
            height={280}
          />
        </div>

        <div className="card p-5">
          <div className="text-sm font-semibold mb-3">Keyboard Insight</div>
          <div className="space-y-3">
            {stats.top_keys.slice(0, 5).map((entry, index) => (
              <div key={entry.key} className="flex items-center gap-3">
                <div
                  className="w-7 h-7 rounded-full flex items-center justify-center mono text-xs"
                  style={{
                    background: "rgba(59,130,246,0.18)",
                    color: "var(--accent)",
                  }}
                >
                  {index + 1}
                </div>
                <div className="flex-1">
                  <div className="text-sm font-medium">{entry.key}</div>
                  <div className="text-xs" style={{ color: "var(--text-3)" }}>
                    {entry.count.toLocaleString()} presses
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="stats-split-grid">
        <div className="card p-5">
          <div className="text-sm font-semibold mb-1">Key Combinations</div>
          <div className="text-xs mb-4" style={{ color: "var(--text-3)" }}>
            Most-used shortcut patterns with modifiers
          </div>
          <ReactApexChart
            options={{
              chart: {
                type: "bar",
                background: "transparent",
                toolbar: { show: false },
              },
              colors: ["#f59e0b"],
              xaxis: {
                categories: stats.top_combos.map((entry) => entry.key),
                labels: { style: { colors: "#4a5a80", fontSize: "10px" } },
                axisBorder: { color: "#1e2d52" },
                axisTicks: { color: "#1e2d52" },
              },
              yaxis: {
                labels: { style: { colors: "#4a5a80", fontSize: "10px" } },
              },
              grid: { borderColor: "#1e2d52", strokeDashArray: 4 },
              plotOptions: { bar: { borderRadius: 3, horizontal: true } },
              dataLabels: { enabled: false },
              tooltip: { theme: "dark" },
            }}
            series={[
              {
                name: "Count",
                data: stats.top_combos.map((entry) => entry.count),
              },
            ]}
            type="bar"
            height={280}
          />
        </div>

        <div className="card p-5">
          <div className="text-sm font-semibold mb-3">
            Combination Breakdown
          </div>
          <div className="space-y-3">
            {stats.top_combos.slice(0, 6).map((entry, index) => (
              <div key={entry.key} className="flex items-center gap-3">
                <div
                  className="w-7 h-7 rounded-full flex items-center justify-center mono text-xs"
                  style={{
                    background: "rgba(245,158,11,0.18)",
                    color: "#f59e0b",
                  }}
                >
                  {index + 1}
                </div>
                <div className="flex-1">
                  <div className="text-sm font-medium">{entry.key}</div>
                  <div className="text-xs" style={{ color: "var(--text-3)" }}>
                    {entry.count.toLocaleString()} uses
                  </div>
                </div>
              </div>
            ))}
            {stats.top_combos.length === 0 && (
              <div className="text-sm" style={{ color: "var(--text-3)" }}>
                No modifier-based combinations recorded yet.
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

export default function StatsPage({
  tracker,
  snapshot,
  activeKeys,
  windowVisible,
}: {
  tracker: TrackerKind;
  snapshot: SessionSnapshot;
  activeKeys: string[];
  windowVisible: boolean;
}) {
  const [mouseStats, setMouseStats] = useState<MouseLifetimeStats | null>(null);
  const [keyboardStats, setKeyboardStats] =
    useState<KeyboardLifetimeStats | null>(null);
  const [keyboardHeatmap, setKeyboardHeatmap] = useState<KeyCount[]>([]);
  const [heatmapRange, setHeatmapRange] = useState(30);
  const [loading, setLoading] = useState(true);

  const load = useCallback(
    (showLoading = false) => {
      if (showLoading) {
        setLoading(true);
      }

      const command =
        tracker === "mouse"
          ? "get_mouse_lifetime_stats"
          : "get_keyboard_lifetime_stats";

      invoke<MouseLifetimeStats | KeyboardLifetimeStats>(command)
        .then((result) => {
          if (tracker === "mouse") {
            setMouseStats(result as MouseLifetimeStats);
          } else {
            setKeyboardStats(result as KeyboardLifetimeStats);
          }
        })
        .catch(console.error)
        .finally(() => setLoading(false));
    },
    [tracker],
  );

  useEffect(() => {
    load(true);
  }, [load, tracker]);

  useEffect(() => {
    if (tracker !== "keyboard") {
      return;
    }

    invoke<KeyCount[]>("get_keyboard_heatmap", { days: heatmapRange })
      .then(setKeyboardHeatmap)
      .catch(console.error);
  }, [tracker, heatmapRange]);

  const activityTotal =
    tracker === "mouse" ? snapshot.mouse.total : snapshot.keyboard.total;

  useEffect(() => {
    if (!windowVisible) {
      return;
    }

    const timeout = setTimeout(() => {
      load(false);

      if (tracker === "keyboard") {
        invoke<KeyCount[]>("get_keyboard_heatmap", { days: heatmapRange })
          .then(setKeyboardHeatmap)
          .catch(console.error);
      }
    }, 180);

    return () => clearTimeout(timeout);
  }, [activityTotal, heatmapRange, load, tracker, windowVisible]);

  if (loading) {
    return (
      <div className="p-6 flex items-center justify-center h-full">
        <div className="text-sm" style={{ color: "var(--text-3)" }}>
          Loading statistics...
        </div>
      </div>
    );
  }

  return (
      <div className="page-shell space-y-6 fade-in">
      <div className="page-header">
        <div>
          <h1 className="text-xl font-bold">
            {tracker === "mouse" ? "Mouse Statistics" : "Keyboard Statistics"}
          </h1>
          <p className="text-sm mt-0.5" style={{ color: "var(--text-3)" }}>
            {tracker === "mouse"
              ? "Lifetime mouse analytics"
              : "Lifetime keyboard analytics"}
          </p>
        </div>
      </div>

      {tracker === "mouse" && mouseStats && (
        <MouseStatsView stats={mouseStats} />
      )}
      {tracker === "keyboard" && keyboardStats && (
        <KeyboardStatsView
          stats={keyboardStats}
          heatmap={keyboardHeatmap}
          heatmapRange={heatmapRange}
          onRangeChange={setHeatmapRange}
          activeKeys={activeKeys}
        />
      )}
    </div>
  );
}
