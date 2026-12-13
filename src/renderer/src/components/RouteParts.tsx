import React, { useEffect } from 'react'
import L from 'leaflet'
import { useMap } from 'react-leaflet'

const FLY_S = 1.6
const DRAW_MS = 600
const lands = new WeakMap<L.Map, number>()
const drawAt = (map: L.Map, n: number) => Math.max(performance.now(), lands.get(map) ?? 0) + n * DRAW_MS

export function drawLeg(e: L.LeafletEvent, n: number) {
  const line = e.target as L.Polyline & { _map: L.Map }
  const el = line.getElement() as SVGPathElement | undefined
  if (!el) return
  const dash = String(line.options.dashArray ?? '').split(' ').filter(Boolean).map(Number)
  const t0 = drawAt(line._map, n)
  el.style.visibility = 'hidden'
  const tick = (now: number) => {
    if (!el.isConnected) return
    const f = (now - t0) / DRAW_MS
    if (f > 0) el.style.visibility = ''
    if (f >= 1) { el.style.strokeDasharray = ''; return }
    if (f > 0) {
      const all = el.getTotalLength(), end = all * f
      const parts: number[] = []
      for (let i = 0, x = 0; x < end; i++) {
        const part = Math.min(dash[i % 2] ?? end, end - x)
        parts.push(part)
        x += part
      }
      if (parts.length % 2) parts.push(all)
      else parts.push(0, all)
      el.style.strokeDasharray = parts.join(' ')
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

export function Fit({ points, maxZoom }: { points: [number, number][]; maxZoom?: number }) {
  const map = useMap()
  const key = JSON.stringify(points)
  const latest = React.useRef(points)
  latest.current = points

  const fitted = React.useRef('')

  useEffect(() => {
    if (points.length === 0 || fitted.current === key) return
    map.invalidateSize({ animate: false })
    const fly = fitted.current !== ''
    fitted.current = key
    if (!fly) {
      if (points.length === 1) map.setView(points[0], 6, { animate: false })
      else map.fitBounds(points, { padding: [60, 60], maxZoom, animate: false })
      return
    }
    const redraw = () => {
      map.fire('viewreset')
      map.eachLayer(l => (l as L.Layer & { getMaplibreMap?: () => { redraw: () => void } }).getMaplibreMap?.()?.redraw())
    }
    if (points.length === 1) map.flyTo(points[0], 6, { duration: FLY_S })
    else map.flyToBounds(points, { padding: [60, 60], maxZoom, duration: FLY_S })
    lands.set(map, performance.now() + FLY_S * 1000)
    map.on('move', redraw)
    const stop = () => { clearTimeout(timer); map.off('move', redraw) }
    const timer = setTimeout(stop, FLY_S * 1000 + 100)
    return stop
  }, [key, map])

  useEffect(() => {
    let width = map.getContainer().clientWidth
    const watch = new ResizeObserver(() => {
      const w = map.getContainer().clientWidth
      map.invalidateSize({ animate: false })
      if (Math.abs(w - width) < 2) return
      width = w
      const p = latest.current
      if (p.length > 1) map.fitBounds(p, { padding: [60, 60], maxZoom, animate: false })
      else if (p.length === 1) map.setView(p[0], 6, { animate: false })
    })
    watch.observe(map.getContainer())
    return () => watch.disconnect()
  }, [map])
  return null
}

export const PLANE = '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M12 2l2 7 8 5v2l-8-2.5-.5 5.500 2.500 2v1L12 21l-4 1v-1l2.500-2L10 13.500 2 16v-2l8-5z" fill="var(--sl-tx-1)" stroke="var(--sl-surface-raised)" stroke-width="1"/></svg>'
const LEG_MS = 7000
export function Plane({ segs }: { segs: [[number, number], [number, number]][] }) {
  const map = useMap()
  const key = JSON.stringify(segs)
  useEffect(() => {
    if (segs.length === 0) return
    const proj = (p: [number, number]) => L.CRS.EPSG3857.project(L.latLng(p))
    const P = segs.map(([a, b]) => [proj(a), proj(b)] as const)
    const marker = L.marker(segs[0][0], { icon: L.divIcon({ className: 'plane', html: PLANE, iconSize: [22, 22], iconAnchor: [11, 11] }), interactive: false, keyboard: false, zIndexOffset: 1000 }).addTo(map)
    const svg = marker.getElement()?.firstElementChild as HTMLElement | null
    let raf = 0, leg = -1
    const t0 = drawAt(map, P.length)
    const place = (i: number, f: number) => {
      const [a, b] = P[i]
      marker.setLatLng(L.CRS.EPSG3857.unproject(L.point(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f)))
      if (i !== leg && svg) { leg = i; svg.style.transform = `rotate(${Math.atan2(b.x - a.x, b.y - a.y) * 180 / Math.PI}deg)` }
    }
    place(0, 0)
    marker.setOpacity(0)
    {
      const tick = (now: number) => {
        if (now >= t0) marker.setOpacity(1)
        const u = (Math.max(0, now - t0) % (LEG_MS * P.length)) / LEG_MS
        place(Math.floor(u), u % 1)
        raf = requestAnimationFrame(tick)
      }
      raf = requestAnimationFrame(tick)
    }
    return () => { cancelAnimationFrame(raf); marker.remove() }
  }, [key, map])
  return null
}
