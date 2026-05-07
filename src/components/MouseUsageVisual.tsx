import { useEffect, useRef, useState } from "react";

interface MouseUsageVisualProps {
  left: number;
  right: number;
  middle: number;
  back?: number;
  forward?: number;
  title?: string;
  subtitle?: string;
}

function intensity(value: number, max: number) {
  if (max <= 0 || value <= 0) return 0;
  return Math.max(0.08, value / max);
}

function mouseFill(button: "left" | "right" | "middle", amount: number) {
  if (amount <= 0) return "rgba(255,255,255,0.035)";
  const alpha = (0.08 + amount * 0.62).toFixed(3);
  return {
    left: `rgba(59,130,246,${alpha})`,
    right: `rgba(244,63,94,${alpha})`,
    middle: `rgba(168,85,247,${alpha})`,
  }[button];
}

function borderColor(button: "left" | "right" | "middle", amount: number) {
  if (amount <= 0) return "var(--border)";
  const alpha = (0.3 + amount * 0.4).toFixed(3);
  return {
    left: `rgba(59,130,246,${alpha})`,
    right: `rgba(244,63,94,${alpha})`,
    middle: `rgba(168,85,247,${alpha})`,
  }[button];
}

export default function MouseUsageVisual({
  left,
  right,
  middle,
  back = 0,
  forward = 0,
  title,
  subtitle,
}: MouseUsageVisualProps) {
  const previousRef = useRef({ left, right, middle });
  const [active, setActive] = useState<"left" | "right" | "middle" | null>(
    null,
  );
  const max = Math.max(left, right, middle, back, forward, 0);
  const total = left + right + middle + back + forward;

  useEffect(() => {
    const prev = previousRef.current;
    const deltas = (["left", "right", "middle"] as const)
      .map((b) => ({ button: b, delta: { left, right, middle }[b] - prev[b] }))
      .filter((entry) => entry.delta > 0)
      .sort((a, b) => b.delta - a.delta);
    previousRef.current = { left, right, middle };
    if (!deltas.length) return;
    setActive(deltas[0].button);
    const timeout = setTimeout(() => setActive(null), 200);
    return () => clearTimeout(timeout);
  }, [left, right, middle]);

  const li = intensity(left, max);
  const ri = intensity(right, max);
  const mi = intensity(middle, max);

  const W = 160;
  const H = 260;
  const cx = W / 2;
  const btnH = 110;

  const bodyPath = `
    M ${cx} 4
    C ${cx - 30} 4 ${cx - 58} 18 ${cx - 68} 42
    C ${cx - 76} 62 ${cx - 78} 86 ${cx - 78} ${btnH}
    C ${cx - 78} ${btnH + 60} ${cx - 72} ${H - 40} ${cx - 42} ${H - 16}
    Q ${cx} ${H} ${cx + 42} ${H - 16}
    C ${cx + 72} ${H - 40} ${cx + 78} ${btnH + 60} ${cx + 78} ${btnH}
    C ${cx + 78} 86 ${cx + 76} 62 ${cx + 68} 42
    C ${cx + 58} 18 ${cx + 30} 4 ${cx} 4
    Z
  `;

  const leftBtnPath = `
    M ${cx} 4
    C ${cx - 30} 4 ${cx - 58} 18 ${cx - 68} 42
    C ${cx - 76} 62 ${cx - 78} 86 ${cx - 78} ${btnH}
    L ${cx - 1} ${btnH}
    L ${cx - 1} 4
    Z
  `;

  const rightBtnPath = `
    M ${cx} 4
    C ${cx + 30} 4 ${cx + 58} 18 ${cx + 68} 42
    C ${cx + 76} 62 ${cx + 78} 86 ${cx + 78} ${btnH}
    L ${cx + 1} ${btnH}
    L ${cx + 1} 4
    Z
  `;

  const seamPath = `M 4 ${btnH} Q ${cx} ${btnH + 14} ${W - 4} ${btnH}`;
  const wheelY = 32;
  const wheelH = 52;
  const wheelW = 18;
  const wheelX = cx - wheelW / 2;
  const ridges = [wheelY + 16, wheelY + 26, wheelY + 36];

  return (
    <div className="card p-5">
      {(title || subtitle) && (
        <div className="mb-4">
          {title && <div className="text-sm font-semibold">{title}</div>}
          {subtitle && (
            <div className="text-xs mt-1" style={{ color: "var(--text-3)" }}>
              {subtitle}
            </div>
          )}
        </div>
      )}

      <div
        style={{
          display: "flex",
          gap: 32,
          alignItems: "center",
          justifyContent: "center",
          flexWrap: "wrap",
        }}
      >
        <svg
          width={W}
          height={H}
          viewBox={`0 0 ${W} ${H}`}
          style={{ display: "block", overflow: "visible", flexShrink: 0 }}
        >
          <defs>
            <clipPath id="mouse-clip">
              <path d={bodyPath} />
            </clipPath>
          </defs>

          <path
            d={bodyPath}
            fill="rgba(255,255,255,0.035)"
            stroke="var(--border)"
            strokeWidth={1.5}
          />

          <path
            d={leftBtnPath}
            fill={mouseFill("left", li)}
            clipPath="url(#mouse-clip)"
            style={{ transition: "fill 0.25s" }}
          />

          <path
            d={rightBtnPath}
            fill={mouseFill("right", ri)}
            clipPath="url(#mouse-clip)"
            style={{ transition: "fill 0.25s" }}
          />

          <path d={bodyPath} fill="transparent" clipPath="url(#mouse-clip)" />

          <ellipse
            cx={cx}
            cy={H * 0.72}
            rx={38}
            ry={52}
            fill="rgba(255,255,255,0.08)"
            opacity={0.25}
            clipPath="url(#mouse-clip)"
          />
          <ellipse
            cx={cx}
            cy={H * 0.7}
            rx={24}
            ry={34}
            fill="rgba(255,255,255,0.06)"
            opacity={0.18}
            clipPath="url(#mouse-clip)"
          />

          <path d={seamPath} fill="none" stroke="var(--border)" strokeWidth={1} />

          <line
            x1={cx}
            y1={4}
            x2={cx}
            y2={btnH - 6}
            stroke="var(--border)"
            strokeWidth={1}
          />

          {active === "left" && (
            <path
              d={leftBtnPath}
              fill="none"
              clipPath="url(#mouse-clip)"
              stroke={borderColor("left", li)}
              strokeWidth={2}
            />
          )}

          {active === "right" && (
            <path
              d={rightBtnPath}
              fill="none"
              clipPath="url(#mouse-clip)"
              stroke={borderColor("right", ri)}
              strokeWidth={2}
            />
          )}

          <rect
            x={wheelX}
            y={wheelY}
            width={wheelW}
            height={wheelH}
            rx={wheelW / 2}
            fill={mi > 0 ? mouseFill("middle", mi) : "rgba(255,255,255,0.03)"}
            stroke={mi > 0 ? borderColor("middle", mi) : "var(--border)"}
            strokeWidth={1}
            style={{ transition: "fill 0.25s, stroke 0.25s" }}
          />

          {ridges.map((y) => (
            <line
              key={y}
              x1={wheelX + 4}
              y1={y}
              x2={wheelX + wheelW - 4}
              y2={y}
              stroke={
                mi > 0
                  ? `rgba(168,85,247,${Math.min(0.9, 0.4 + mi * 0.5).toFixed(2)})`
                  : "var(--border)"
              }
              strokeWidth={1.5}
              strokeLinecap="round"
              style={{ transition: "stroke 0.25s" }}
            />
          ))}

          {active === "middle" && (
            <rect
              x={wheelX - 2}
              y={wheelY - 2}
              width={wheelW + 4}
              height={wheelH + 4}
              rx={wheelW / 2 + 2}
              fill="none"
              stroke={borderColor("middle", mi)}
              strokeWidth={2}
            />
          )}
        </svg>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 8,
            minWidth: 150,
          }}
        >
          {[
            { key: "left" as const, label: "Left", value: left, color: "var(--left)" },
            { key: "right" as const, label: "Right", value: right, color: "var(--right)" },
            { key: "middle" as const, label: "Scroll", value: middle, color: "var(--middle)" },
          ].map(({ key, label, value, color }) => {
            const pct = max > 0 ? (value / max) * 100 : 0;
            return (
              <div key={key}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    marginBottom: 4,
                  }}
                >
                  <span style={{ fontSize: 12, color: "var(--text-3)" }}>{label}</span>
                  <strong
                    className="mono"
                    style={{
                      fontSize: 13,
                      color,
                      fontWeight: active === key ? 600 : 500,
                    }}
                  >
                    {value.toLocaleString()}
                  </strong>
                </div>
                <div
                  style={{
                    height: 3,
                    borderRadius: 2,
                    background: "var(--border)",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      height: "100%",
                      width: `${pct}%`,
                      background: color,
                      borderRadius: 2,
                      transition: "width 0.4s ease",
                    }}
                  />
                </div>
              </div>
            );
          })}

          <div
            style={{
              marginTop: 6,
              display: "grid",
              gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
              gap: 8,
            }}
          >
            {[
              { label: "Back", value: back, color: "#f59e0b" },
              { label: "Forward", value: forward, color: "#14b8a6" },
            ].map((item) => (
              <div
                key={item.label}
                style={{
                  border: "1px solid var(--border)",
                  borderRadius: 8,
                  padding: "8px 10px",
                  background: "rgba(255,255,255,0.02)",
                }}
              >
                <div style={{ fontSize: 11, color: "var(--text-3)" }}>{item.label}</div>
                <div className="mono" style={{ marginTop: 3, color: item.color, fontSize: 13 }}>
                  {item.value.toLocaleString()}
                </div>
              </div>
            ))}
          </div>

          <div
            style={{
              marginTop: 8,
              paddingTop: 8,
              borderTop: "0.5px solid var(--border)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "baseline",
            }}
          >
            <span style={{ fontSize: 12, color: "var(--text-3)" }}>Total</span>
            <strong className="mono" style={{ fontSize: 15, color: "var(--text-1)" }}>
              {total.toLocaleString()}
            </strong>
          </div>
        </div>
      </div>
    </div>
  );
}
