export type Point = [number, number];

/** Monotone cubic interpolation for ordered x values. Flat segments stay flat. */
export function linePath(points: Point[]) {
  if (points.length < 2) return points[0] ? `M ${points[0].join(" ")}` : "";
  const slopes = points.slice(1).map(([x, y], i) => (y - points[i][1]) / (x - points[i][0]));
  const tangents = points.map((_, i) => {
    if (!i) return slopes[0];
    if (i === points.length - 1) return slopes[i - 1];
    const prev = slopes[i - 1], next = slopes[i];
    return prev * next > 0 ? (2 * prev * next) / (prev + next) : 0;
  });
  return points.slice(1).reduce((path, [x, y], i) => {
    const [px, py] = points[i];
    const d = (x - px) / 3;
    return `${path} C ${(px + d).toFixed(2)} ${(py + tangents[i] * d).toFixed(2)} ${(x - d).toFixed(2)} ${(y - tangents[i + 1] * d).toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)}`;
  }, `M ${points[0].join(" ")}`);
}

export function areaPath(points: Point[], baseline: number, line = linePath(points)) {
  return points.length > 0 ? `${line} L ${points.at(-1)![0]} ${baseline} L ${points[0][0]} ${baseline} Z` : "";
}
