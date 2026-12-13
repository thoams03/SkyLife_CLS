import { useEffect, useState } from 'react'
import { create } from 'zustand'

export interface AppSettings {
  theme:       'dark' | 'light'
  clockMode:   'zulu' | 'local'
  timeFormat:  '24h'  | '12h'
  altimeter:   'inhg' | 'hpa'
  temperature: 'f'    | 'c'
  loaded: boolean
}

interface SettingsStore extends AppSettings {
  load: () => Promise<void>
  patch: (partial: Partial<AppSettings>) => void
}

export const useSettingsStore = create<SettingsStore>((set) => ({
  theme:       'dark',
  clockMode:   'zulu',
  timeFormat:  '24h',
  altimeter:   'inhg',
  temperature: 'f',
  loaded: false,

  patch: (partial) => set(partial),

  load: async () => {
    const g = window.skylife.settings.get
    const [theme, clockMode, timeFormat, altimeter, temperature] =
      await Promise.all([
        g('theme'), g('clockMode'), g('timeFormat'), g('altimeter'), g('temperature')
      ])
    const activeTheme = (theme ?? 'dark') as AppSettings['theme']
    document.documentElement.setAttribute('data-theme', activeTheme)
    set({
      theme:       activeTheme,
      clockMode:   (clockMode   ?? 'zulu')  as AppSettings['clockMode'],
      timeFormat:  (timeFormat  ?? '24h')   as AppSettings['timeFormat'],
      altimeter:   (altimeter   ?? 'inhg')  as AppSettings['altimeter'],
      temperature: (temperature ?? 'f')     as AppSettings['temperature'],
      loaded: true,
    })
  }
}))


export const cToF = (c: number) => Math.round(c * 9 / 5 + 32)

export const inHgToHpa = (v: number) => Math.round(v * 33.8639)

export function fmtTemp(celsius: number | null | undefined, unit: 'f' | 'c'): string {
  if (celsius == null) return 'None'
  return unit === 'f' ? `${cToF(celsius)}°F` : `${celsius}°C`
}

export function fmtAltimeter(inHg: number | null | undefined, unit: 'inhg' | 'hpa'): string {
  if (inHg == null) return 'None'
  return unit === 'hpa' ? `${inHgToHpa(inHg)} hPa` : `${inHg.toFixed(2)} inHg`
}

type ClockMode = 'zulu' | 'local'
type TimeFormat = '24h' | '12h'

export function fmtClock(
  value: Date | string | number | null | undefined,
  clockMode: ClockMode,
  timeFormat: TimeFormat
): string {
  if (value == null || value === '') return 'None'
  const d = value instanceof Date ? value
    : typeof value === 'string' && !/Z|[+-]\d\d:?\d\d$/.test(value) ? new Date(value.replace(' ', 'T') + 'Z')
    : new Date(value)
  if (isNaN(d.getTime())) return 'None'
  const time = d.toLocaleTimeString('en-US', {
    hour: '2-digit', minute: '2-digit',
    hourCycle: timeFormat === '12h' ? 'h12' : 'h23',
    timeZone: clockMode === 'zulu' ? 'UTC' : undefined,
  })
  return clockMode === 'zulu' ? `${time}z` : time
}

export const clockLabel = (clockMode: ClockMode) => (clockMode === 'zulu' ? 'Zulu' : 'Local')

export function useClock(tickMs = 5000) {
  const clockMode = useSettingsStore(s => s.clockMode)
  const timeFormat = useSettingsStore(s => s.timeFormat)
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), tickMs)
    return () => clearInterval(id)
  }, [tickMs])
  return { text: fmtClock(now, clockMode, timeFormat), label: `${clockLabel(clockMode)} time` }
}

export function fmtDateTime(
  iso: string | null | undefined,
  clockMode: ClockMode,
  timeFormat: TimeFormat
): string {
  return iso ? fmtClock(iso, clockMode, timeFormat) : 'None'
}

export function useWhen() {
  const { clockMode, timeFormat } = useSettingsStore()
  return (v: string | null | undefined, withTime = true) => {
    if (!v) return 'None'
    const d = new Date(/Z|[+-]\d\d:?\d\d$/.test(v) ? v : `${v.replace(' ', 'T')}Z`)
    if (isNaN(d.getTime())) return 'None'
    const date = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: clockMode === 'zulu' ? 'UTC' : undefined })
    return withTime ? `${date}, ${fmtClock(d, clockMode, timeFormat)}` : date
  }
}
