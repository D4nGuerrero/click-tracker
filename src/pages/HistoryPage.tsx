import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import ReactApexChart from "react-apexcharts";
import type { ApexOptions } from "apexcharts";
import { Calendar, TrendingUp, Keyboard, MousePointerClick } from "lucide-react";
import type { KeyboardHistoryRow, MouseHistoryRow, TrackerKind } from "../types";

const RANGE_OPTIONS = [
  { id: "7d", label: "7d", days: 7 },
  { id: "30d", label: "30d", days: 30 },
  { id: "6mo", label: "6mo", days: 180 },
  { id: "1yr", label: "1yr", days: 365 },
  { id: "all", label: "All", days: null },
  { id: "custom", label: "Custom", days: null },
] as const;

export default function HistoryPage({ tracker }: { tracker: TrackerKind }) {
  const [mouseData, setMouseData] = useState<MouseHistoryRow[]>([]);
  const [keyboardData, setKeyboardData] = useState<KeyboardHistoryRow[]>([]);
  const [range, setRange] = useState<(typeof RANGE_OPTIONS)[number]["id"]>("30d");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<"chart" | "table">("chart");

  useEffect(() => {
    setLoading(true);
    const command = tracker === "mouse" ? "get_mouse_history" : "get_keyboard_history";
    const selectedRange = RANGE_OPTIONS.find((option) => option.id === range);
    const payload =
      range === "custom"
        ? { days: null as number | null, startDate: customStart || null, endDate: customEnd || null }
        : { days: selectedRange?.days ?? null, startDate: null, endDate: null };

    invoke<MouseHistoryRow[] | KeyboardHistoryRow[]>(command, payload)
      .then((result) => {
        if (tracker === "mouse") {
          setMouseData(result as MouseHistoryRow[]);
        } else {
          setKeyboardData(result as KeyboardHistoryRow[]);
        }
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [range, tracker, customStart, customEnd]);

  const data = tracker === "mouse" ? mouseData : keyboardData;
  const totalForRange = data.reduce((sum, row) => sum + row.total, 0);
  const avgPerDay = data.length ? Math.round(totalForRange / data.length) : 0;
  const maxDay = data.reduce((max, row) => (row.total > max.total ? row : max), data[0] ?? { date: "—", total: 0 });

  const chartOptions: ApexOptions = {
    chart: {
      type: "area",
      background: "transparent",
      toolbar: { show: false },
      zoom: { enabled: false },
      animations: { enabled: true, speed: 400 },
    },
    stroke: { curve: "smooth", width: tracker === "mouse" ? [2, 2, 2, 2, 2, 2.5] : [2.5] },
    fill: {
      type: "gradient",
      gradient: { shadeIntensity: 1, opacityFrom: 0.35, opacityTo: 0.02 },
    },
    colors: tracker === "mouse"
      ? ["#3b82f6", "#f43f5e", "#a855f7", "#f59e0b", "#14b8a6", "#22c55e"]
      : ["#3b82f6"],
    xaxis: {
      categories: data.map((row) => row.date),
      labels: { style: { colors: "#4a5a80", fontSize: "11px" }, rotate: -30 },
      axisBorder: { color: "#1e2d52" },
      axisTicks: { color: "#1e2d52" },
    },
    yaxis: {
      labels: {
        style: { colors: "#4a5a80", fontSize: "11px" },
        formatter: (value) => value.toLocaleString(),
      },
    },
    grid: { borderColor: "#1e2d52", strokeDashArray: 4 },
    tooltip: { theme: "dark", x: { format: "yyyy-MM-dd" } },
    legend: {
      labels: { colors: "#8899bb" },
      position: "top",
      horizontalAlign: "right",
    },
    dataLabels: { enabled: false },
  };

  const chartSeries =
    tracker === "mouse"
      ? [
          { name: "Left", data: mouseData.map((row) => row.left) },
          { name: "Right", data: mouseData.map((row) => row.right) },
          { name: "Middle", data: mouseData.map((row) => row.middle) },
          { name: "Back", data: mouseData.map((row) => row.back) },
          { name: "Forward", data: mouseData.map((row) => row.forward) },
          { name: "Total", data: mouseData.map((row) => row.total) },
        ]
      : [{ name: "Keystrokes", data: keyboardData.map((row) => row.total) }];

  return (
    <div className="p-6 space-y-6 fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold">{tracker === "mouse" ? "Mouse History" : "Keyboard History"}</h1>
          <p className="text-sm mt-0.5" style={{ color: "var(--text-3)" }}>
            {tracker === "mouse" ? "Mouse trends over time" : "Keyboard trends over time"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-lg overflow-hidden" style={{ border: "1px solid var(--border)" }}>
            {["chart", "table"].map((value) => (
              <button
                key={value}
                onClick={() => setView(value as "chart" | "table")}
                className="px-3 py-2 text-xs font-medium capitalize transition-colors"
                style={{
                  background: view === value ? "var(--accent)" : "transparent",
                  color: view === value ? "#fff" : "var(--text-2)",
                }}
              >
                {value}
              </button>
            ))}
          </div>

          <div className="flex rounded-lg overflow-hidden" style={{ border: "1px solid var(--border)" }}>
            {RANGE_OPTIONS.map((value) => (
              <button
                key={value.id}
                onClick={() => setRange(value.id)}
                className="px-3 py-2 text-xs font-medium transition-colors"
                style={{
                  background: range === value.id ? "var(--bg-card2)" : "transparent",
                  color: range === value.id ? "var(--text-1)" : "var(--text-2)",
                }}
              >
                {value.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {range === "custom" && (
        <div className="card p-4 flex items-end gap-3">
          <div className="flex-1">
            <div className="text-xs mb-2" style={{ color: "var(--text-3)" }}>Start Date</div>
            <input type="date" value={customStart} onChange={(e) => setCustomStart(e.target.value)} className="history-date-input w-full" />
          </div>
          <div className="flex-1">
            <div className="text-xs mb-2" style={{ color: "var(--text-3)" }}>End Date</div>
            <input type="date" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} className="history-date-input w-full" />
          </div>
        </div>
      )}

      <div className="grid grid-cols-3 gap-4">
        {[
          {
            label: tracker === "mouse" ? "Total Clicks" : "Total Keystrokes",
            value: totalForRange.toLocaleString(),
            icon: tracker === "mouse" ? <MousePointerClick size={16} /> : <Keyboard size={16} />,
            color: "var(--accent)",
          },
          {
            label: "Avg / Day",
            value: avgPerDay.toLocaleString(),
            icon: <TrendingUp size={16} />,
            color: "#22c55e",
          },
          {
            label: "Peak Day",
            value: maxDay?.date || "—",
            sub: maxDay ? `${maxDay.total.toLocaleString()} events` : "",
            icon: <Calendar size={16} />,
            color: "#f43f5e",
          },
        ].map((item) => (
          <div key={item.label} className="card p-4">
            <div className="flex items-center gap-2 mb-2" style={{ color: "var(--text-3)" }}>
              {item.icon}
              <span className="text-xs uppercase tracking-wider">{item.label}</span>
            </div>
            <div className="mono text-2xl font-bold" style={{ color: item.color }}>{item.value}</div>
            {item.sub && (
              <div className="text-xs mt-1" style={{ color: "var(--text-3)" }}>
                {item.sub}
              </div>
            )}
          </div>
        ))}
      </div>

      {loading ? (
        <div className="card p-12 flex items-center justify-center">
          <div className="text-sm" style={{ color: "var(--text-3)" }}>Loading...</div>
        </div>
      ) : view === "chart" ? (
        <div className="card p-5">
          <div className="text-sm font-semibold mb-4">
            {tracker === "mouse" ? "Mouse activity" : "Keyboard activity"} over {range === "custom" ? "custom range" : RANGE_OPTIONS.find((option) => option.id === range)?.label?.toLowerCase()}
          </div>
          {data.length === 0 ? (
            <div className="flex items-center justify-center h-48 text-sm" style={{ color: "var(--text-3)" }}>
              No data yet
            </div>
          ) : (
            <ReactApexChart options={chartOptions} series={chartSeries} type="area" height={320} />
          )}
        </div>
      ) : tracker === "mouse" ? (
        <div className="card overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr style={{ borderBottom: "1px solid var(--border)", background: "var(--bg-card2)" }}>
                {["Date", "Left", "Right", "Middle", "Back", "Forward", "Total"].map((heading) => (
                  <th key={heading} className="px-4 py-3 text-left text-xs uppercase tracking-wider font-semibold" style={{ color: "var(--text-3)" }}>
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {mouseData.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-sm" style={{ color: "var(--text-3)" }}>
                    No data yet
                  </td>
                </tr>
              ) : (
                [...mouseData].reverse().map((row) => (
                  <tr key={row.date} style={{ borderBottom: "1px solid var(--border)" }}>
                    <td className="px-4 py-3 mono text-xs" style={{ color: "var(--text-2)" }}>{row.date}</td>
                    <td className="px-4 py-3 mono" style={{ color: "var(--left)" }}>{row.left.toLocaleString()}</td>
                    <td className="px-4 py-3 mono" style={{ color: "var(--right)" }}>{row.right.toLocaleString()}</td>
                    <td className="px-4 py-3 mono" style={{ color: "var(--middle)" }}>{row.middle.toLocaleString()}</td>
                    <td className="px-4 py-3 mono" style={{ color: "#f59e0b" }}>{row.back.toLocaleString()}</td>
                    <td className="px-4 py-3 mono" style={{ color: "#14b8a6" }}>{row.forward.toLocaleString()}</td>
                    <td className="px-4 py-3 mono font-bold">{row.total.toLocaleString()}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="card overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr style={{ borderBottom: "1px solid var(--border)", background: "var(--bg-card2)" }}>
                {["Date", "Total", "Unique Keys", "Top Key", "Top Count"].map((heading) => (
                  <th key={heading} className="px-4 py-3 text-left text-xs uppercase tracking-wider font-semibold" style={{ color: "var(--text-3)" }}>
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {keyboardData.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-sm" style={{ color: "var(--text-3)" }}>
                    No data yet
                  </td>
                </tr>
              ) : (
                [...keyboardData].reverse().map((row) => (
                  <tr key={row.date} style={{ borderBottom: "1px solid var(--border)" }}>
                    <td className="px-4 py-3 mono text-xs" style={{ color: "var(--text-2)" }}>{row.date}</td>
                    <td className="px-4 py-3 mono font-bold">{row.total.toLocaleString()}</td>
                    <td className="px-4 py-3 mono" style={{ color: "#22c55e" }}>{row.unique_keys.toLocaleString()}</td>
                    <td className="px-4 py-3 mono" style={{ color: "var(--accent)" }}>{row.top_key}</td>
                    <td className="px-4 py-3 mono">{row.top_key_count.toLocaleString()}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
