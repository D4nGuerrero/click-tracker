import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Keyboard as KeyboardIcon, MousePointerClick, RotateCcw } from "lucide-react";
import Keyboard from "../components/Keyboard";
import MouseUsageVisual from "../components/MouseUsageVisual";
import type { SessionSnapshot, TrackerKind } from "../types";

interface Props {
  snapshot: SessionSnapshot;
  paused: boolean;
  tracker: TrackerKind;
  activeKeys: string[];
}

function CounterCard({
  label,
  count,
  color,
  accent,
  icon,
}: {
  label: string;
  count: number;
  color: string;
  accent: string;
  icon: React.ReactNode;
}) {
  const [bumped, setBumped] = useState(false);
  const prev = useRef(count);

  useEffect(() => {
    if (count !== prev.current) {
      setBumped(true);
      const timeout = setTimeout(() => setBumped(false), 130);
      prev.current = count;
      return () => clearTimeout(timeout);
    }
  }, [count]);

  const pct = (count / Math.max(1, count)) * 100;

  return (
    <div
      className="card-glow p-6 flex flex-col gap-4 relative overflow-hidden fade-in"
      style={{ borderTopColor: color, borderTopWidth: 2 }}
    >
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: `radial-gradient(ellipse 60% 40% at 50% 0%, ${color}14 0%, transparent 70%)`,
        }}
      />

      <div className="flex items-center justify-between relative">
        <span
          className="text-sm font-semibold uppercase tracking-widest"
          style={{ color: accent }}
        >
          {label}
        </span>
        <div
          className="w-8 h-8 rounded-full flex items-center justify-center"
          style={{ background: `${color}1a` }}
        >
          {icon}
        </div>
      </div>

      <div
        className={`mono counter-number font-bold leading-none relative ${bumped ? "counter-bump" : ""}`}
        style={{ color: "var(--text-1)" }}
      >
        {count.toLocaleString()}
      </div>

      <div className="h-1 rounded-full" style={{ background: "var(--border)" }}>
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{ width: `${pct}%`, background: color }}
        />
      </div>
    </div>
  );
}

function MouseLive({
  snapshot,
  paused,
}: {
  snapshot: SessionSnapshot;
  paused: boolean;
}) {
  const stats = snapshot.mouse;
  const total = stats.total || 1;
  const leftPct = ((stats.left / total) * 100).toFixed(1);
  const rightPct = ((stats.right / total) * 100).toFixed(1);
  const midPct = ((stats.middle / total) * 100).toFixed(1);
  const backPct = ((stats.back / total) * 100).toFixed(1);
  const forwardPct = ((stats.forward / total) * 100).toFixed(1);

  return (
    <>
      <div className="metric-grid metric-grid-3">
        <CounterCard
          label="Left Click"
          count={stats.left}
          color="var(--left)"
          accent="#60a5fa"
          icon={
            <MousePointerClick size={14} style={{ color: "var(--left)" }} />
          }
        />
        <CounterCard
          label="Right Click"
          count={stats.right}
          color="var(--right)"
          accent="#fb7185"
          icon={
            <MousePointerClick size={14} style={{ color: "var(--right)" }} />
          }
        />
        <CounterCard
          label="Middle Click"
          count={stats.middle}
          color="var(--middle)"
          accent="#c084fc"
          icon={
            <MousePointerClick size={14} style={{ color: "var(--middle)" }} />
          }
        />
      </div>

      <div className="metric-grid metric-grid-2">
        <CounterCard
          label="Back Button"
          count={stats.back}
          color="#f59e0b"
          accent="#fbbf24"
          icon={<MousePointerClick size={14} style={{ color: "#f59e0b" }} />}
        />
        <CounterCard
          label="Forward Button"
          count={stats.forward}
          color="#14b8a6"
          accent="#2dd4bf"
          icon={<MousePointerClick size={14} style={{ color: "#14b8a6" }} />}
        />
      </div>

      <div className="mouse-live-grid">
        <div
          className="card p-6 relative overflow-hidden"
          style={{ borderColor: "var(--border-glow)" }}
        >
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                "radial-gradient(ellipse 80% 100% at 50% 0%, rgba(59,130,246,0.06) 0%, transparent 70%)",
            }}
          />
          <div className="live-total-layout relative">
            <div>
              <div
                className="text-sm font-semibold uppercase tracking-widest mb-2"
                style={{ color: "var(--text-3)" }}
              >
                Total Session Clicks
              </div>
              <div
                className="mono live-total-number font-bold"
                style={{ color: "var(--accent)" }}
              >
                {stats.total.toLocaleString()}
              </div>
            </div>

            <div className="distribution-panel">
              <div
                className="text-xs mb-2 text-right"
                style={{ color: "var(--text-3)" }}
              >
                Distribution
              </div>
              <div className="flex h-3 rounded-full overflow-hidden gap-0.5">
                <div
                  style={{ width: `${leftPct}%`, background: "var(--left)" }}
                  title={`Left: ${leftPct}%`}
                />
                <div
                  style={{ width: `${rightPct}%`, background: "var(--right)" }}
                  title={`Right: ${rightPct}%`}
                />
                <div
                  style={{ width: `${midPct}%`, background: "var(--middle)" }}
                  title={`Middle: ${midPct}%`}
                />
                <div
                  style={{ width: `${backPct}%`, background: "#f59e0b" }}
                  title={`Back: ${backPct}%`}
                />
                <div
                  style={{ width: `${forwardPct}%`, background: "#14b8a6" }}
                  title={`Forward: ${forwardPct}%`}
                />
              </div>
              <div
                className="flex justify-between mt-2 text-xs"
                style={{ color: "var(--text-3)" }}
              >
                <span style={{ color: "var(--left)" }}>L {leftPct}%</span>
                <span style={{ color: "var(--right)" }}>R {rightPct}%</span>
                <span style={{ color: "var(--middle)" }}>M {midPct}%</span>
                <span style={{ color: "#f59e0b" }}>B {backPct}%</span>
                <span style={{ color: "#14b8a6" }}>F {forwardPct}%</span>
              </div>
            </div>
          </div>
        </div>

        <MouseUsageVisual
          left={stats.left}
          right={stats.right}
          middle={stats.middle}
          back={stats.back}
          forward={stats.forward}
          title="Session Mouse Map"
          subtitle="Live click activity by button"
        />
      </div>

      <div className="metric-grid metric-grid-3">
        {[
          {
            label: "Left / Right Ratio",
            value: stats.right
              ? `${(stats.left / stats.right).toFixed(2)}x`
              : "—",
          },
          {
            label: "Most Active Button",
            value:
              stats.left >= stats.right &&
              stats.left >= stats.middle &&
              stats.left >= stats.back &&
              stats.left >= stats.forward
                ? "Left"
                : stats.right >= stats.middle &&
                    stats.right >= stats.back &&
                    stats.right >= stats.forward
                  ? "Right"
                  : stats.middle >= stats.back && stats.middle >= stats.forward
                    ? "Middle"
                    : stats.back >= stats.forward
                      ? "Back"
                      : "Forward",
          },
          {
            label: "Session State",
            value: paused ? "Paused" : `${stats.total.toLocaleString()} clicks`,
          },
        ].map((item) => (
          <div key={item.label} className="card p-4 text-center">
            <div className="text-xs mb-2" style={{ color: "var(--text-3)" }}>
              {item.label}
            </div>
            <div className="mono text-lg font-bold">{item.value}</div>
          </div>
        ))}
      </div>
    </>
  );
}

function KeyboardLiveView({
  snapshot,
  activeKeys,
}: {
  snapshot: SessionSnapshot;
  activeKeys: string[];
}) {
  const stats = snapshot.keyboard;
  const topKeys = [...stats.top_keys];

  return (
    <>
      <div className="keyboard-live-grid">
        <div className="keyboard-heatmap-pane">
          <Keyboard
            keys={stats.keys}
            activeKeys={activeKeys}
            title="Session Heatmap"
            subtitle="Live keyboard activity for the current session"
          />
        </div>
      </div>

      <div className="metric-grid metric-grid-3">
        {[
          { label: "Session Keystrokes", value: stats.total.toLocaleString() },
          { label: "Most Active Key", value: topKeys[0]?.key ?? "—" },
          { label: "Keys Used", value: stats.unique_keys.toLocaleString() },
        ].map((item) => (
          <div key={item.label} className="card p-4 text-center">
            <div
              className="flex justify-center mb-2"
              style={{ color: "var(--accent)" }}
            >
              <KeyboardIcon size={15} />
            </div>
            <div className="text-xs mb-2" style={{ color: "var(--text-3)" }}>
              {item.label}
            </div>
            <div className="mono text-lg font-bold">{item.value}</div>
          </div>
        ))}
      </div>
    </>
  );
}

export default function LivePage({
  snapshot,
  paused,
  tracker,
  activeKeys,
}: Props) {
  const handleReset = async () => {
    await invoke("reset_session");
  };

  return (
    <div className="page-shell space-y-6 fade-in">
      <div className="page-header">
        <div>
          <h1 className="text-xl font-bold">
            {tracker === "mouse"
              ? "Mouse Live Counters"
              : "Keyboard Live Counters"}
          </h1>
          <p className="text-sm mt-0.5" style={{ color: "var(--text-3)" }}>
            {tracker === "mouse"
              ? "Real-time mouse activity tracking"
              : "Real-time keyboard activity tracking"}
          </p>
        </div>
        <div className="flex gap-2">
          {paused && <span className="paused-badge">Tracking Paused</span>}
          <button className="btn-danger" onClick={handleReset}>
            <RotateCcw size={13} />
            Reset Session
          </button>
        </div>
      </div>

      {tracker === "mouse" ? (
        <MouseLive snapshot={snapshot} paused={paused} />
      ) : (
        <KeyboardLiveView snapshot={snapshot} activeKeys={activeKeys} />
      )}
    </div>
  );
}
