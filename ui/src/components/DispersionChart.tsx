import { useMemo, useState } from 'react';
import type { Shot } from '../types/shot';
import './DispersionChart.css';

interface DispersionChartProps {
  shots: Shot[];
}

interface PlottedShot {
  x: number; // lateral offset in yards (+ right, - left)
  y: number; // carry distance in yards
  club: string;
  index: number;
  isLatest: boolean;
}

/**
 * Estimate lateral offset from available angle data.
 * Priority: launch_angle_horizontal > spin_axis_deg > club_path_deg
 * Falls back to 0 (center line) if no angle data.
 */
function estimateLateralOffset(shot: Shot): number {
  const carry = shot.carry_spin_adjusted ?? shot.estimated_carry_yards;
  let angleDeg: number | null = null;

  if (shot.launch_angle_horizontal != null) {
    angleDeg = shot.launch_angle_horizontal;
  } else if (shot.spin_axis_deg != null) {
    // Spin axis gives an approximation of curvature direction
    angleDeg = shot.spin_axis_deg * 0.6;
  } else if (shot.club_path_deg != null) {
    angleDeg = shot.club_path_deg * 0.4;
  }

  if (angleDeg == null) return 0;
  return carry * Math.tan((angleDeg * Math.PI) / 180);
}

export function DispersionChart({ shots }: DispersionChartProps) {
  const [selectedClub, setSelectedClub] = useState<string | null>(null);

  const clubs = useMemo(() => {
    const set = new Set(shots.map((s) => s.club));
    return Array.from(set);
  }, [shots]);

  const filteredShots = useMemo(() => {
    if (selectedClub === null) return shots;
    return shots.filter((s) => s.club === selectedClub);
  }, [shots, selectedClub]);

  const plotted: PlottedShot[] = useMemo(() => {
    return filteredShots.map((shot, i) => ({
      x: estimateLateralOffset(shot),
      y: shot.carry_spin_adjusted ?? shot.estimated_carry_yards,
      club: shot.club,
      index: i + 1,
      isLatest: i === filteredShots.length - 1,
    }));
  }, [filteredShots]);

  // Compute bounds for the chart
  const bounds = useMemo(() => {
    if (plotted.length === 0) {
      return { minX: -30, maxX: 30, minY: 0, maxY: 250 };
    }

    const xs = plotted.map((p) => p.x);
    const ys = plotted.map((p) => p.y);

    const maxAbsX = Math.max(Math.abs(Math.min(...xs)), Math.abs(Math.max(...xs)), 15);
    const lateralPad = Math.ceil(maxAbsX / 10) * 10 + 10;

    const minY = Math.max(0, Math.floor((Math.min(...ys) - 20) / 25) * 25);
    const maxY = Math.ceil((Math.max(...ys) + 20) / 25) * 25;

    return {
      minX: -lateralPad,
      maxX: lateralPad,
      minY,
      maxY: Math.max(maxY, minY + 50), // at least 50yd range
    };
  }, [plotted]);

  // SVG dimensions and mapping
  const svgWidth = 400;
  const svgHeight = 500;
  const padding = { top: 30, right: 50, bottom: 40, left: 50 };
  const chartW = svgWidth - padding.left - padding.right;
  const chartH = svgHeight - padding.top - padding.bottom;

  const toSvgX = (val: number) =>
    padding.left + ((val - bounds.minX) / (bounds.maxX - bounds.minX)) * chartW;
  const toSvgY = (val: number) =>
    padding.top + (1 - (val - bounds.minY) / (bounds.maxY - bounds.minY)) * chartH;

  // Grid lines
  const yStep = bounds.maxY - bounds.minY <= 100 ? 25 : 50;
  const yGridLines: number[] = [];
  for (let y = bounds.minY; y <= bounds.maxY; y += yStep) {
    yGridLines.push(y);
  }

  const xStep = bounds.maxX <= 20 ? 10 : bounds.maxX <= 50 ? 20 : 25;
  const xGridLines: number[] = [];
  for (let x = bounds.minX; x <= bounds.maxX; x += xStep) {
    xGridLines.push(x);
  }

  // Stats summary
  const stats = useMemo(() => {
    if (plotted.length === 0) return null;
    const ys = plotted.map((p) => p.y);
    const xs = plotted.map((p) => p.x);
    const avgCarry = ys.reduce((a, b) => a + b, 0) / ys.length;
    const avgLateral = xs.reduce((a, b) => a + b, 0) / xs.length;
    const spreadX = Math.max(...xs) - Math.min(...xs);
    const spreadY = Math.max(...ys) - Math.min(...ys);
    return { avgCarry, avgLateral, spreadX, spreadY };
  }, [plotted]);

  const hasAngleData = filteredShots.some(
    (s) => s.launch_angle_horizontal != null || s.spin_axis_deg != null || s.club_path_deg != null
  );

  if (shots.length === 0) {
    return (
      <div className="dispersion dispersion--empty">
        <div className="dispersion__badge">EXPERIMENTAL</div>
        <p className="dispersion__empty-text">No shots recorded yet</p>
        <p className="dispersion__empty-hint">Hit some shots to see your dispersion pattern</p>
      </div>
    );
  }

  return (
    <div className="dispersion">
      <div className="dispersion__header">
        <div className="dispersion__title-row">
          <h2 className="dispersion__title">Shot Dispersion</h2>
          <span className="dispersion__badge">EXPERIMENTAL</span>
        </div>
        {!hasAngleData && (
          <p className="dispersion__no-angle-hint">
            No horizontal angle data — shots plotted on center line. Enable K-LD7 horizontal radar
            for lateral dispersion.
          </p>
        )}
      </div>

      {/* Club filter */}
      {clubs.length > 1 && (
        <div className="dispersion__filters">
          <button
            className={`dispersion__filter ${selectedClub === null ? 'dispersion__filter--active' : ''}`}
            onClick={() => setSelectedClub(null)}
          >
            All ({shots.length})
          </button>
          {clubs.map((club) => (
            <button
              key={club}
              className={`dispersion__filter ${selectedClub === club ? 'dispersion__filter--active' : ''}`}
              onClick={() => setSelectedClub(club)}
            >
              {club.toUpperCase()}
            </button>
          ))}
        </div>
      )}

      {/* Chart */}
      <div className="dispersion__chart-container">
        <svg
          className="dispersion__svg"
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          preserveAspectRatio="xMidYMid meet"
        >
          <defs>
            <radialGradient id="shot-dot-gradient">
              <stop offset="0%" stopColor="var(--color-gold)" stopOpacity="1" />
              <stop offset="100%" stopColor="var(--color-gold)" stopOpacity="0.6" />
            </radialGradient>
            <radialGradient id="shot-dot-latest">
              <stop offset="0%" stopColor="#fff" stopOpacity="1" />
              <stop offset="100%" stopColor="var(--color-gold)" stopOpacity="0.8" />
            </radialGradient>
          </defs>

          {/* Y-axis grid lines (distance) */}
          {yGridLines.map((y) => (
            <g key={`y-${y}`}>
              <line
                x1={padding.left}
                y1={toSvgY(y)}
                x2={svgWidth - padding.right}
                y2={toSvgY(y)}
                className="dispersion__grid-line"
              />
              <text
                x={padding.left - 8}
                y={toSvgY(y) + 4}
                className="dispersion__axis-label dispersion__axis-label--right"
              >
                {y}
              </text>
            </g>
          ))}

          {/* X-axis grid lines (lateral) */}
          {xGridLines.map((x) => (
            <g key={`x-${x}`}>
              <line
                x1={toSvgX(x)}
                y1={padding.top}
                x2={toSvgX(x)}
                y2={svgHeight - padding.bottom}
                className={`dispersion__grid-line ${x === 0 ? 'dispersion__grid-line--center' : ''}`}
              />
              <text
                x={toSvgX(x)}
                y={svgHeight - padding.bottom + 18}
                className="dispersion__axis-label dispersion__axis-label--center"
              >
                {x === 0 ? '0' : x > 0 ? `${x}R` : `${Math.abs(x)}L`}
              </text>
            </g>
          ))}

          {/* Axis labels */}
          <text
            x={svgWidth / 2}
            y={svgHeight - 4}
            className="dispersion__axis-title dispersion__axis-title--center"
          >
            Lateral (yards)
          </text>
          <text
            x={12}
            y={svgHeight / 2}
            className="dispersion__axis-title"
            transform={`rotate(-90, 12, ${svgHeight / 2})`}
          >
            Carry (yards)
          </text>

          {/* Average crosshair */}
          {stats && plotted.length >= 2 && (
            <g className="dispersion__avg-crosshair">
              <line
                x1={toSvgX(stats.avgLateral) - 10}
                y1={toSvgY(stats.avgCarry)}
                x2={toSvgX(stats.avgLateral) + 10}
                y2={toSvgY(stats.avgCarry)}
              />
              <line
                x1={toSvgX(stats.avgLateral)}
                y1={toSvgY(stats.avgCarry) - 10}
                x2={toSvgX(stats.avgLateral)}
                y2={toSvgY(stats.avgCarry) + 10}
              />
            </g>
          )}

          {/* Shot dots */}
          {plotted.map((p, i) => (
            <g key={i}>
              {p.isLatest && (
                <circle
                  cx={toSvgX(p.x)}
                  cy={toSvgY(p.y)}
                  r="12"
                  className="dispersion__dot-ring"
                />
              )}
              <circle
                cx={toSvgX(p.x)}
                cy={toSvgY(p.y)}
                r={p.isLatest ? 6 : 5}
                fill={p.isLatest ? 'url(#shot-dot-latest)' : 'url(#shot-dot-gradient)'}
                className={`dispersion__dot ${p.isLatest ? 'dispersion__dot--latest' : ''}`}
              />
              <title>
                #{p.index} — {p.club.toUpperCase()}: {p.y.toFixed(0)}yd carry
                {p.x !== 0 ? `, ${Math.abs(p.x).toFixed(1)}yd ${p.x > 0 ? 'right' : 'left'}` : ''}
              </title>
            </g>
          ))}
        </svg>
      </div>

      {/* Summary stats */}
      {stats && plotted.length >= 2 && (
        <div className="dispersion__stats">
          <div className="dispersion__stat">
            <span className="dispersion__stat-value">{stats.avgCarry.toFixed(0)}</span>
            <span className="dispersion__stat-label">Avg Carry</span>
          </div>
          <div className="dispersion__stat">
            <span className="dispersion__stat-value">{stats.spreadY.toFixed(0)}</span>
            <span className="dispersion__stat-label">Depth Spread</span>
          </div>
          {hasAngleData && (
            <>
              <div className="dispersion__stat">
                <span className="dispersion__stat-value">{stats.spreadX.toFixed(0)}</span>
                <span className="dispersion__stat-label">Width Spread</span>
              </div>
              <div className="dispersion__stat">
                <span className="dispersion__stat-value">
                  {stats.avgLateral >= 0
                    ? `${stats.avgLateral.toFixed(1)}R`
                    : `${Math.abs(stats.avgLateral).toFixed(1)}L`}
                </span>
                <span className="dispersion__stat-label">Avg Lateral</span>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
