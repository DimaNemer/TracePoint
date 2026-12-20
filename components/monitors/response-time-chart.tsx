import { ChartNoAxesCombined } from "lucide-react";

type ResponsePoint = {
  timestamp: string;
  responseTimeMs: number;
  samples: number;
};

type ResponseTimeChartProps = {
  data: ResponsePoint[];
};

export default function ResponseTimeChart({
  data,
}: ResponseTimeChartProps) {
  if (data.length === 0) {
    return (
      <div className="flex min-h-56 flex-col items-center justify-center gap-3">
        <ChartNoAxesCombined
          size={36}
          className="text-tp-subtle"
        />

        <p className="text-sm text-tp-muted">
          No HTTP response measurements available
        </p>
      </div>
    );
  }

  const width = 800;
  const height = 240;
  const padding = 45;

  const hasTrend = data.length > 1;

  const maxValue = Math.max(
    1,
    ...data.map((point) => point.responseTimeMs)
  );

  const firstTime = Date.parse(
    data[0].timestamp
  );

  const lastTime = Date.parse(
    data[data.length - 1].timestamp
  );

  const duration = Math.max(
    1,
    lastTime - firstTime
  );

  const points = data.map((point) => ({
    ...point,

    x:
      data.length === 1
        ? width / 2
        : padding +
          ((Date.parse(point.timestamp) -
            firstTime) /
            duration) *
            (width - padding * 2),

    y:
      height -
      padding -
      (point.responseTimeMs / maxValue) *
        (height - padding * 2),
  }));

  const formatTime = (timestamp: string) =>
    new Intl.DateTimeFormat("en-GB", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
    }).format(new Date(timestamp));

  return (
    <div className="mt-4">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full"
        role="img"
        aria-label="Average HTTP response time in milliseconds"
      >
        {[0, 0.25, 0.5, 0.75, 1].map(
          (fraction) => {
            const y =
              height -
              padding -
              fraction *
                (height - padding * 2);

            return (
              <g key={fraction}>
                <line
                  x1={padding}
                  x2={width - padding}
                  y1={y}
                  y2={y}
                  stroke="var(--color-tp-border)"
                  strokeDasharray="4 4"
                />

                <text
                  x={padding - 8}
                  y={y + 4}
                  textAnchor="end"
                  fill="var(--color-tp-subtle)"
                  fontSize="11"
                >
                  {Math.round(
                    maxValue * fraction
                  )}
                </text>
              </g>
            );
          }
        )}

        {/* Draw a line only when multiple points exist */}
        {hasTrend && (
          <polyline
            points={points
              .map(({ x, y }) => `${x},${y}`)
              .join(" ")}
            fill="none"
            stroke="var(--color-tp-accent)"
            strokeWidth="2.5"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}

        {/* Display recorded measurements */}
        {points.map((point) => (
          <circle
            key={point.timestamp}
            cx={point.x}
            cy={point.y}
            r={hasTrend ? 3 : 4}
            fill="var(--color-tp-accent)"
          >
            <title>
              {`${formatTime(point.timestamp)} UTC — ${point.responseTimeMs} ms (${point.samples} samples)`}
            </title>
          </circle>
        ))}
      </svg>

      {/* Display timestamps */}
      <div className="flex justify-between text-xs text-tp-subtle">
        {!hasTrend ? (
          <span className="w-full text-center">
            {formatTime(data[0].timestamp)}
          </span>
        ) : (
          <>
            <span>
              {formatTime(data[0].timestamp)}
            </span>

            <span>
              {formatTime(
                data[data.length - 1].timestamp
              )}
            </span>
          </>
        )}
      </div>

      {/* Explain why a trend is not available yet */}
      {!hasTrend && (
        <p className="mt-3 text-center text-sm text-tp-muted">
          More monitoring intervals are needed
          to display a response time trend.
        </p>
      )}

      <p className="mt-3 text-center text-xs text-tp-subtle">
        Average recorded HTTP response time (ms) · UTC
      </p>
    </div>
  );
}