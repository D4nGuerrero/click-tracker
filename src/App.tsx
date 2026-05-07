import { HashRouter, Routes, Route, NavLink } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";

import LivePage from "./pages/LivePage";
import HistoryPage from "./pages/HistoryPage";
import StatsPage from "./pages/StatsPage";
import SettingsPage from "./pages/SettingsPage";

import {
  MousePointerClick,
  BarChart3,
  History,
  Settings,
  Pause,
  Play,
  Download,
  Keyboard,
} from "lucide-react";
import type { SessionSnapshot, TrackerKind } from "./types";
import type { KeyVisualEvent } from "./types";

function isTauriRuntime() {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function normalizeFrontendKey(key: string) {
  if (key.length === 1) {
    return key.toUpperCase();
  }

  const map: Record<string, string> = {
    Escape: "Esc",
    " ": "Space",
    Spacebar: "Space",
    ArrowUp: "Up",
    ArrowDown: "Down",
    ArrowLeft: "Left",
    ArrowRight: "Right",
    Control: "Ctrl",
    AltGraph: "Alt",
    Meta: "Win",
    OS: "Win",
    ContextMenu: "Menu",
    PageUp: "PgUp",
    PageDown: "PgDn",
    Delete: "Del",
    Insert: "Ins",
    CapsLock: "Caps",
  };

  return map[key] ?? key;
}

export default function App() {
  const [snapshot, setSnapshot] = useState<SessionSnapshot>({
    mouse: { left: 0, right: 0, middle: 0, back: 0, forward: 0, total: 0 },
    keyboard: { total: 0, unique_keys: 0, top_keys: [], keys: [] },
  });
  const [paused, setPaused] = useState(false);
  const [tracker, setTracker] = useState<TrackerKind>("mouse");
  const [activeVisualKeys, setActiveVisualKeys] = useState<string[]>([]);
  const [windowVisible, setWindowVisible] = useState(true);
  const pressedKeysRef = useRef<Set<string>>(new Set());
  const visualTimersRef = useRef<Map<string, number>>(new Map());

  const setKeyVisual = (key: string, pressed: boolean) => {
    window.clearTimeout(visualTimersRef.current.get(key));
    visualTimersRef.current.delete(key);

    if (pressed) {
      pressedKeysRef.current.add(key);
      setActiveVisualKeys(Array.from(pressedKeysRef.current));
      return;
    }

    const timeout = window.setTimeout(() => {
      pressedKeysRef.current.delete(key);
      visualTimersRef.current.delete(key);
      setActiveVisualKeys(Array.from(pressedKeysRef.current));
    }, 120);
    visualTimersRef.current.set(key, timeout);
  };

  useEffect(() => {
    const onContextMenu = (event: MouseEvent) => {
      event.preventDefault();
    };

    window.addEventListener("contextmenu", onContextMenu, true);
    return () => window.removeEventListener("contextmenu", onContextMenu, true);
  }, []);

  useEffect(() => {
    if (!isTauriRuntime()) {
      return;
    }

    invoke<SessionSnapshot>("get_session_snapshot").then(setSnapshot).catch(() => {});
    invoke<boolean>("is_paused").then(setPaused).catch(() => {});

    const unlisten = listen<SessionSnapshot>("session-update", (e) => {
      if (!document.hidden) {
        setSnapshot(e.payload);
      }
    });

    const unlistenPause = listen<boolean>("tracking-paused", (e) => {
      setPaused(e.payload);
    });

    const unlistenWindowVisibility = listen<boolean>("window-visibility", (e) => {
      setWindowVisible(e.payload);
      if (!e.payload) {
        pressedKeysRef.current.clear();
        visualTimersRef.current.forEach((timeout) => window.clearTimeout(timeout));
        visualTimersRef.current.clear();
        setActiveVisualKeys([]);
      }
    });

    const unlistenReset = listen("session-reset", () => {
      setSnapshot({
        mouse: { left: 0, right: 0, middle: 0, back: 0, forward: 0, total: 0 },
        keyboard: { total: 0, unique_keys: 0, top_keys: [], keys: [] },
      });
    });

    const unlistenKeyVisual = listen<KeyVisualEvent>("key-visual", (e) => {
      if (!document.hidden) {
        setKeyVisual(e.payload.key, e.payload.pressed);
      }
    });

    const onVisibilityChange = () => {
      if (!document.hidden) {
        invoke<SessionSnapshot>("get_session_snapshot").then(setSnapshot).catch(() => {});
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const key = normalizeFrontendKey(event.key);
      if (!key || pressedKeysRef.current.has(key)) {
        return;
      }

      setKeyVisual(key, true);
    };

    const onKeyUp = (event: KeyboardEvent) => {
      const key = normalizeFrontendKey(event.key);
      if (!key) {
        return;
      }

      setKeyVisual(key, false);
      invoke<SessionSnapshot>("record_frontend_key", {
        key,
        ctrl: event.ctrlKey,
        alt: event.altKey,
        shift: event.shiftKey,
        meta: event.metaKey,
      }).then(setSnapshot).catch(() => {});
    };

    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      unlisten.then((f) => f());
      unlistenPause.then((f) => f());
      unlistenWindowVisibility.then((f) => f());
      unlistenReset.then((f) => f());
      unlistenKeyVisual.then((f) => f());
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      visualTimersRef.current.forEach((timeout) => window.clearTimeout(timeout));
      visualTimersRef.current.clear();
    };
  }, []);

  const handleTogglePause = async () => {
    const nowPaused = await invoke<boolean>("toggle_pause");
    setPaused(nowPaused);
  };

  const handleExport = async () => {
    try {
      const path = await invoke<string>("export_csv", { days: null as number | null });
      console.log("Exported to:", path);
    } catch (e) {
      console.error(e);
    }
  };

  const sessionTotal =
    tracker === "mouse" ? snapshot.mouse.total : snapshot.keyboard.total;

  return (
    <HashRouter>
      <div className="flex h-screen" style={{ background: "var(--bg-deep)" }}>
        {/* Sidebar */}
        <aside
          className="flex flex-col w-56 flex-shrink-0 border-r"
          style={{ background: "var(--bg-base)", borderColor: "var(--border)" }}
        >
          {/* Logo */}
          <div className="flex items-center gap-3 px-5 py-5 border-b" style={{ borderColor: "var(--border)" }}>
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center"
              style={{ background: "var(--accent)", boxShadow: "0 0 16px var(--accent-glow)" }}
            >
              <MousePointerClick size={16} color="#fff" />
            </div>
            <div>
              <div className="font-bold text-sm tracking-wide" style={{ color: "var(--text-1)" }}>
                ClickPulse
              </div>
              <div className="text-xs" style={{ color: "var(--text-3)" }}>
                v1.0.0
              </div>
            </div>
          </div>

          {/* Status badge */}
          <div className="px-4 py-3">
            {paused ? (
              <div className="paused-badge">
                <Pause size={10} /> Paused
              </div>
            ) : (
              <div className="live-badge">
                <span className="live-dot" /> Live
              </div>
            )}
          </div>

          {/* Nav links */}
          <nav className="flex flex-col gap-1 px-3 flex-1">
            <NavLink to="/" className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`} end>
              <MousePointerClick size={16} /> Live
            </NavLink>
            <NavLink to="/history" className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
              <History size={16} /> History
            </NavLink>
            <NavLink to="/stats" className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
              <BarChart3 size={16} /> Statistics
            </NavLink>
            <NavLink to="/settings" className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
              <Settings size={16} /> Settings
            </NavLink>
          </nav>

          {/* Bottom actions */}
          <div className="px-3 py-4 border-t space-y-2" style={{ borderColor: "var(--border)" }}>
            <button className="btn-ghost w-full justify-center text-xs" onClick={handleTogglePause}>
              {paused ? <><Play size={13} /> Resume</> : <><Pause size={13} /> Pause</>}
            </button>
            <button className="btn-ghost w-full justify-center text-xs" onClick={handleExport}>
              <Download size={13} /> Export CSV
            </button>
          </div>

          {/* Session total mini-display */}
          <div
            className="mx-3 mb-3 p-3 rounded-lg text-center"
            style={{ background: "var(--bg-card)", border: "1px solid var(--border)" }}
          >
            <div className="text-xs mb-1" style={{ color: "var(--text-3)" }}>
              {tracker === "mouse" ? "MOUSE TOTAL" : "KEYBOARD TOTAL"}
            </div>
            <div className="mono text-2xl font-bold" style={{ color: "var(--accent)" }}>
              {sessionTotal.toLocaleString()}
            </div>
          </div>
        </aside>

        <main className="flex-1 overflow-hidden flex flex-col">
          <div
            className="px-6 py-4 border-b flex items-center justify-between"
            style={{ borderColor: "var(--border)", background: "rgba(13,18,37,0.92)" }}
          >
            <div
              className="segmented-control"
              style={{ border: "1px solid var(--border)" }}
            >
              {[
                { value: "mouse" as const, label: "Mouse", icon: MousePointerClick },
                { value: "keyboard" as const, label: "Keyboard", icon: Keyboard },
              ].map((item) => {
                const Icon = item.icon;
                const active = tracker === item.value;
                return (
                  <button
                    key={item.value}
                    className={`segment-button ${active ? "active" : ""}`}
                    onClick={() => setTracker(item.value)}
                  >
                    <Icon size={14} />
                    {item.label}
                  </button>
                );
              })}
            </div>
            <div className="text-xs" style={{ color: "var(--text-3)" }}>
              {tracker === "mouse" ? "Mouse tracking" : "Keyboard tracking"}
            </div>
          </div>

          <div className="flex-1 overflow-auto">
          <Routes>
            <Route path="/" element={<LivePage snapshot={snapshot} paused={paused} tracker={tracker} activeKeys={activeVisualKeys} />} />
            <Route path="/history" element={<HistoryPage tracker={tracker} />} />
            <Route path="/stats" element={<StatsPage tracker={tracker} snapshot={snapshot} activeKeys={activeVisualKeys} windowVisible={windowVisible} />} />
            <Route path="/settings" element={<SettingsPage paused={paused} onTogglePause={handleTogglePause} />} />
          </Routes>
          </div>
        </main>
      </div>
    </HashRouter>
  );
}
