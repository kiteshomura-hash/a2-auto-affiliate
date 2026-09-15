"use client";

/**
 * 中央の円形コントロール。
 * 外周に進捗ドーナツ（SVG）、内側がタップ領域。
 * 色はデザイントークンをそのまま使用する。
 */

const SIZE = 260;
const STROKE = 6;
const R = (SIZE - STROKE * 2) / 2 - 10;
const CIRC = 2 * Math.PI * R;

export function Dial({
  progress,
  total,
  label,
  sublabel,
  icon,
  onTap,
  disabled,
  busy,
  accent = "cyan",
}: {
  progress: number; // 0..total
  total: number;
  label: string;
  sublabel: string;
  icon: string;
  onTap: () => void;
  disabled?: boolean;
  busy?: boolean;
  accent?: "cyan" | "amber" | "ok";
}) {
  const ratio = total > 0 ? Math.min(1, progress / total) : 0;
  const dash = CIRC * ratio;
  const color = accent === "amber" ? "var(--amber)" : accent === "ok" ? "var(--ok)" : "var(--cyan)";

  return (
    <div className="dial-wrap">
      <svg
        className="dial-svg"
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        preserveAspectRatio="xMidYMid meet"
      >
        {/* 目盛りの土台 */}
        <circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={R}
          fill="none"
          stroke="var(--line)"
          strokeWidth={STROKE}
        />
        {/* 進捗 */}
        <circle
          className={busy ? "dial-arc busy" : "dial-arc"}
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={R}
          fill="none"
          stroke={color}
          strokeWidth={STROKE}
          strokeLinecap="butt"
          strokeDasharray={`${dash} ${CIRC - dash}`}
          transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
          style={{ filter: `drop-shadow(0 0 8px ${color})` }}
        />
      </svg>

      <button
        className={`dial-btn${disabled ? " off" : ""}`}
        onClick={onTap}
        disabled={disabled || busy}
        style={{ borderColor: disabled ? "var(--line)" : color }}
      >
        <span className="dial-icon mono" style={{ color: disabled ? "var(--text-soft)" : color }}>
          {icon}
        </span>
        <span className="dial-label">{label}</span>
        <span className="dial-sub mono">{sublabel}</span>
      </button>
    </div>
  );
}
