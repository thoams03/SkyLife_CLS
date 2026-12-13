import { SCHENGEN_COUNTRIES } from '../../../main/utils/schengen'

export function customsStatus(
  leg: { arrival_icao: string; requires_customs_stop: number; customs_stop_icao: string | null },
  from: string | undefined, to: string | undefined
): { tone: 'good' | 'warn' | 'muted'; text: string } {
  if (leg.requires_customs_stop === 1) return leg.customs_stop_icao
    ? { tone: 'good', text: `Stop at ${leg.customs_stop_icao}` }
    : { tone: 'warn', text: `No customs at ${leg.arrival_icao}, choose a stop` }
  if (!from || !to) return { tone: 'muted', text: 'Not known' }
  if (from === to || (SCHENGEN_COUNTRIES.has(from) && SCHENGEN_COUNTRIES.has(to))) return { tone: 'muted', text: 'Not needed' }
  return { tone: 'good', text: `Cleared on arrival at ${leg.arrival_icao}` }
}
