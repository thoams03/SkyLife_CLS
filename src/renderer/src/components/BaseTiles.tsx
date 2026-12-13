import React, { useEffect } from 'react'
import { AttributionControl, useMap } from 'react-leaflet'
import { maplibreGL } from '@maplibre/maplibre-gl-leaflet'
import { prewarm, setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'
import { useSettingsStore } from '../store/settingsStore'

setWorkerUrl(workerUrl)
prewarm()

const link = (href: string, text: string) => `<a href="${href}" target="_blank">${text}</a>`
const CREDIT = `${link('https://openfreemap.org', 'OpenFreeMap')} ${link('https://www.openmaptiles.org/', '&copy; OpenMapTiles')}, data from ${link('https://www.openstreetmap.org/copyright', 'OpenStreetMap')}`

export default function BaseTiles() {
  const map = useMap()
  const style = useSettingsStore(s => s.theme) === 'light' ? 'positron' : 'dark'

  useEffect(() => {
    map.setMaxZoom(18)
    const layer = maplibreGL({
      style: `https://tiles.openfreemap.org/styles/${style}`,
      fadeDuration: 0,
      attributionControl: { customAttribution: CREDIT },
    })
    map.addLayer(layer)
    return () => { map.removeLayer(layer) }
  }, [map, style])

  return <AttributionControl prefix={false} />
}
