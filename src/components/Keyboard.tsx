import type { KeyCount } from "../types";

const KEYBOARD_LAYOUT = [
  [
    { key: "Esc", width: 1.15 },
    { key: "1", width: 1 },
    { key: "2", width: 1 },
    { key: "3", width: 1 },
    { key: "4", width: 1 },
    { key: "5", width: 1 },
    { key: "6", width: 1 },
    { key: "7", width: 1 },
    { key: "8", width: 1 },
    { key: "9", width: 1 },
    { key: "0", width: 1 },
    { key: "-", width: 1 },
    { key: "=", width: 1 },
    { key: "Backspace", width: 2.25 },
  ],
  [
    { key: "Tab", width: 1.55 },
    { key: "Q", width: 1 },
    { key: "W", width: 1 },
    { key: "E", width: 1 },
    { key: "R", width: 1 },
    { key: "T", width: 1 },
    { key: "Y", width: 1 },
    { key: "U", width: 1 },
    { key: "I", width: 1 },
    { key: "O", width: 1 },
    { key: "P", width: 1 },
    { key: "[", width: 1 },
    { key: "]", width: 1 },
    { key: "\\", width: 1.7 },
  ],
  [
    { key: "Caps", width: 1.85 },
    { key: "A", width: 1 },
    { key: "S", width: 1 },
    { key: "D", width: 1 },
    { key: "F", width: 1 },
    { key: "G", width: 1 },
    { key: "H", width: 1 },
    { key: "J", width: 1 },
    { key: "K", width: 1 },
    { key: "L", width: 1 },
    { key: ";", width: 1 },
    { key: "'", width: 1 },
    { key: "Enter", width: 2.4 },
  ],
  [
    { key: "Shift", width: 2.45 },
    { key: "Z", width: 1 },
    { key: "X", width: 1 },
    { key: "C", width: 1 },
    { key: "V", width: 1 },
    { key: "B", width: 1 },
    { key: "N", width: 1 },
    { key: "M", width: 1 },
    { key: ",", width: 1 },
    { key: ".", width: 1 },
    { key: "/", width: 1 },
    { key: "Shift", width: 2.75 },
  ],
  [
    { key: "Ctrl", width: 1.35 },
    { key: "Win", width: 1.15 },
    { key: "Alt", width: 1.15 },
    { key: "Space", width: 6.45 },
    { key: "Alt", width: 1.15 },
    { key: "Win", width: 1.15 },
    { key: "Menu", width: 1.15 },
    { key: "Ctrl", width: 1.35 },
  ],
] as const;

// ── Option 1: Continuous HSL sweep (240° blue → 0° red) ──────────────────────
function heatColor(intensity: number) {
  if (intensity <= 0) return "hsla(220, 14%, 60%, 0.06)";

  // Hue sweeps from 240 (blue) → 120 (green) → 60 (yellow) → 0 (red)
  const hue = Math.round(240 - intensity * 240);
  const sat = Math.round(55 + intensity * 40); // 55 % → 95 %
  const lit = Math.round(52 - intensity * 14); // 52 % → 38 %
  const alpha = (0.15 + intensity * 0.75).toFixed(2);
  return `hsla(${hue}, ${sat}%, ${lit}%, ${alpha})`;
}

function heatBorder(intensity: number) {
  if (intensity <= 0) return "var(--border)";
  const hue = Math.round(240 - intensity * 240);
  const alpha = (0.35 + intensity * 0.45).toFixed(2);
  return `hsla(${hue}, 80%, 45%, ${alpha})`;
}

function heatGlow(intensity: number) {
  if (intensity < 0.1) return "none";
  const hue = Math.round(240 - intensity * 240);
  const spread = Math.round(10 + intensity * 10);
  const alpha = (0.08 + intensity * 0.18).toFixed(2);
  return `0 0 ${spread}px hsla(${hue}, 90%, 55%, ${alpha})`;
}

// keeps key labels readable against any heat color
// function heatTextColor(intensity: number) {
//   return intensity > 0.55 ? "rgba(255,255,255,0.92)" : "var(--text)";
// }

export default function Keyboard({
  keys,
  activeKeys = [],
  title,
  subtitle,
}: {
  keys: KeyCount[];
  activeKeys?: string[];
  title?: string;
  subtitle?: string;
}) {
  const lookup = new Map(keys.map((entry) => [entry.key, entry.count]));
  const activeLookup = new Set(activeKeys);
  const max = Math.max(0, ...keys.map((entry) => entry.count));

  return (
    <div className="card p-5 space-y-4">
      {(title || subtitle) && (
        <div>
          {title && <div className="text-sm font-semibold">{title}</div>}
          {subtitle && (
            <div className="text-xs mt-1" style={{ color: "var(--text-3)" }}>
              {subtitle}
            </div>
          )}
        </div>
      )}

      <div className="keyboard-shell">
        <div className="keyboard-stage">
          {KEYBOARD_LAYOUT.map((row, rowIndex) => (
            <div key={rowIndex} className="keyboard-row">
              {row.map((item, index) => {
                const count = lookup.get(item.key) ?? 0;
                const intensity = max === 0 ? 0 : count / max;
                const isActive = activeLookup.has(item.key);

                return (
                  <div
                    key={`${rowIndex}-${index}-${item.key}`}
                    className={`keyboard-key ${isActive ? "keyboard-key-active" : ""}`}
                    style={{
                      flex: item.width,
                      background: heatColor(intensity),
                      borderColor: heatBorder(intensity),
                      boxShadow: isActive
                        ? "0 0 0 2px rgba(232,237,248,0.18), 0 0 22px rgba(239,68,68,0.28)"
                        : heatGlow(intensity),
                    }}
                    title={`${item.key}: ${count.toLocaleString()}`}
                  >
                    <span className="keyboard-key-label">{item.key}</span>
                    <span className="keyboard-key-count mono">
                      {count > 0 ? count.toLocaleString() : ""}
                    </span>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
