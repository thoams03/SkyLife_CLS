type Point = [number, number]

export function planLine(waypoints: { lat: number; lon: number; type?: string }[], dep?: Point, arr?: Point): { line: Point[]; links: [Point, Point][] } {
  const from = waypoints[0]?.type === 'apt' ? 1 : 0
  const to = waypoints.length - (waypoints[waypoints.length - 1]?.type === 'apt' ? 1 : 0)
  const line = waypoints.slice(from, to).filter(w => Number.isFinite(w.lat) && Number.isFinite(w.lon)).map(w => [w.lat, w.lon] as Point)
  const links: [Point, Point][] = []
  if (line.length) {
    if (dep) links.push([dep, line[0]])
    if (arr) links.push([line[line.length - 1], arr])
  }
  return { line, links }
}
