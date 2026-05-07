import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Save, Trash2, Download, Pause, Play, Monitor, Database, Keyboard } from "lucide-react";

interface AppSettings {
  autostart: boolean;
  pause_hotkey: string;
  data_retention_days: number;
  minimize_to_tray: boolean;
}

interface Props {
  paused: boolean;
  onTogglePause: () => void;
}

function SettingRow({
  icon,
  label,
  description,
  children,
}: {
  icon: React.ReactNode;
  label: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className="flex items-center justify-between py-4 px-5"
      style={{ borderBottom: "1px solid var(--border)" }}
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5" style={{ color: "var(--text-3)" }}>{icon}</div>
        <div>
          <div className="text-sm font-medium">{label}</div>
          <div className="text-xs mt-0.5" style={{ color: "var(--text-3)" }}>
            {description}
          </div>
        </div>
      </div>
      <div className="ml-4 flex-shrink-0">{children}</div>
    </div>
  );
}

function SectionHeader({ icon, title }: { icon: React.ReactNode; title: string }) {
  return (
    <div
      className="flex items-center gap-2 px-5 py-3"
      style={{
        background: "var(--bg-card2)",
        borderBottom: "1px solid var(--border)",
        color: "var(--text-3)",
      }}
    >
      {icon}
      <span className="text-xs font-semibold uppercase tracking-widest">{title}</span>
    </div>
  );
}

export default function SettingsPage({ paused, onTogglePause }: Props) {
  const [settings, setSettings] = useState<AppSettings>({
    autostart: true,
    pause_hotkey: "F8",
    data_retention_days: 36500,
    minimize_to_tray: true,
  });
  const [saved, setSaved] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportPath, setExportPath] = useState("");

  useEffect(() => {
    invoke<AppSettings>("get_settings")
      .then(setSettings)
      .catch(console.error);
  }, []);

  const handleSave = async () => {
    try {
      await invoke("save_settings", { settings });
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (e) {
      console.error(e);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const path = await invoke<string>("export_csv", { days: null });
      setExportPath(path);
      setTimeout(() => setExportPath(""), 5000);
    } catch (e) {
      console.error(e);
    } finally {
      setExporting(false);
    }
  };

  const handleApplyRetention = async () => {
    try {
      await invoke("apply_data_retention", { days: settings.data_retention_days });
    } catch (e) {
      console.error(e);
    }
  };

  const HOTKEYS = ["F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12"];
  const RETENTION_OPTIONS = [
    { label: "30 days", value: 30 },
    { label: "90 days", value: 90 },
    { label: "1 year", value: 365 },
    { label: "Forever", value: 36500 },
  ];

  return (
    <div className="p-6 space-y-6 fade-in">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold">Settings</h1>
          <p className="text-sm mt-0.5" style={{ color: "var(--text-3)" }}>
            Configure ClickPulse behavior
          </p>
        </div>
        <button
          className={`btn-primary ${saved ? "opacity-75" : ""}`}
          onClick={handleSave}
        >
          <Save size={13} />
          {saved ? "Saved!" : "Save Changes"}
        </button>
      </div>

      {/* Tracking section */}
      <div className="card overflow-hidden">
        <SectionHeader icon={<Monitor size={14} />} title="Tracking" />

        <SettingRow
          icon={<Pause size={15} />}
          label="Tracking Status"
          description="Pause or resume global mouse and keyboard tracking"
        >
          <button
            onClick={onTogglePause}
            className={paused ? "btn-primary" : "btn-danger"}
            style={paused ? { background: "#22c55e" } : {}}
          >
            {paused ? <><Play size={13} /> Resume</> : <><Pause size={13} /> Pause</>}
          </button>
        </SettingRow>

        <SettingRow
          icon={<Keyboard size={15} />}
          label="Pause/Resume Hotkey"
          description="Global hotkey to toggle tracking on/off"
        >
          <select
            value={settings.pause_hotkey}
            onChange={(e) =>
              setSettings((s) => ({ ...s, pause_hotkey: e.target.value }))
            }
            style={{
              background: "var(--bg-card2)",
              border: "1px solid var(--border)",
              color: "var(--text-1)",
              borderRadius: "8px",
              padding: "7px 12px",
              fontSize: "13px",
              fontFamily: "'Space Mono', monospace",
            }}
          >
            {HOTKEYS.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </SettingRow>
      </div>

      {/* System section */}
      <div className="card overflow-hidden">
        <SectionHeader icon={<Monitor size={14} />} title="System" />

        <SettingRow
          icon={<Monitor size={15} />}
          label="Auto-start with Windows"
          description="Launch ClickPulse automatically when Windows starts"
        >
          <label className="toggle">
            <input
              type="checkbox"
              checked={settings.autostart}
              onChange={(e) =>
                setSettings((s) => ({ ...s, autostart: e.target.checked }))
              }
            />
            <span className="toggle-slider" />
          </label>
        </SettingRow>

        <SettingRow
          icon={<Monitor size={15} />}
          label="Minimize to Tray on Close"
          description="Hide to system tray instead of quitting when the window is closed"
        >
          <label className="toggle">
            <input
              type="checkbox"
              checked={settings.minimize_to_tray}
              onChange={(e) =>
                setSettings((s) => ({ ...s, minimize_to_tray: e.target.checked }))
              }
            />
            <span className="toggle-slider" />
          </label>
        </SettingRow>
      </div>

      {/* Data section */}
      <div className="card overflow-hidden">
        <SectionHeader icon={<Database size={14} />} title="Data Management" />

        <SettingRow
          icon={<Database size={15} />}
          label="Data Retention"
          description="How long to keep click history in the local database"
        >
          <div className="flex gap-2 items-center">
            <select
              value={settings.data_retention_days}
              onChange={(e) =>
                setSettings((s) => ({
                  ...s,
                  data_retention_days: parseInt(e.target.value),
                }))
              }
              style={{
                background: "var(--bg-card2)",
                border: "1px solid var(--border)",
                color: "var(--text-1)",
                borderRadius: "8px",
                padding: "7px 12px",
                fontSize: "13px",
              }}
            >
              {RETENTION_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <button className="btn-ghost text-xs" onClick={handleApplyRetention}>
              Apply Now
            </button>
          </div>
        </SettingRow>

        <SettingRow
          icon={<Download size={15} />}
          label="Export All Data"
          description="Download your complete click history as a CSV file"
        >
          <button
            className="btn-ghost"
            onClick={handleExport}
            disabled={exporting}
          >
            <Download size={13} />
            {exporting ? "Exporting..." : "Export CSV"}
          </button>
        </SettingRow>

        {exportPath && (
          <div className="px-5 pb-3">
            <div
              className="text-xs rounded-lg px-3 py-2 mono"
              style={{
                background: "rgba(34,197,94,0.08)",
                border: "1px solid rgba(34,197,94,0.2)",
                color: "#22c55e",
              }}
            >
              ✓ Exported to: {exportPath}
            </div>
          </div>
        )}

        <SettingRow
          icon={<Trash2 size={15} />}
          label="Clear All Data"
          description="Permanently delete all click history from the local database"
        >
          <button
            className="btn-danger"
            onClick={() => {
              if (window.confirm("Delete ALL click history? This cannot be undone.")) {
                invoke("apply_data_retention", { days: 0 }).catch(console.error);
              }
            }}
          >
            <Trash2 size={13} />
            Clear All
          </button>
        </SettingRow>
      </div>

      {/* About section */}
      <div
        className="card p-5 text-center"
        style={{ borderColor: "var(--border-glow)" }}
      >
        <div
          className="w-10 h-10 rounded-xl flex items-center justify-center mx-auto mb-3"
          style={{ background: "var(--accent)", boxShadow: "0 0 20px var(--accent-glow)" }}
        >
          <span style={{ fontSize: 18 }}>🖱️</span>
        </div>
        <div className="text-sm font-bold">ClickPulse v1.0.0</div>
        <div className="text-xs mt-1" style={{ color: "var(--text-3)" }}>
          Global mouse and keyboard tracker built with Tauri 2.0 + Rust + React
        </div>
        <div className="text-xs mt-1" style={{ color: "var(--text-3)" }}>
          Data stored locally in SQLite — no internet connection required
        </div>
      </div>
    </div>
  );
}
