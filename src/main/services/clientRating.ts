export function drawDeparture(rand = Math.random): { lead: number; minutes: number } {
  return { lead: 40 + Math.floor(rand() * 5) * 5, minutes: 15 + Math.floor(rand() * 4) * 5 }
}

export function windowStart(now: number, lead: number): string {
  const step = 5 * 60_000
  return new Date(Math.ceil((now + lead * 60_000) / step) * step).toISOString()
}

export function departureOffsetMin(outTime: string | null, start: string | null, minutes: number | null): number {
  if (!outTime || !start || !minutes) return 0
  const out = Date.parse(outTime), open = Date.parse(start), close = open + minutes * 60_000
  if (out > close) return Math.floor((out - close) / 60_000)
  return out < open ? -Math.floor((open - out) / 60_000) || 0 : 0
}

export function calculateClientRating(
  landingVsFpm: number | null,
  landingGForce: number | null,
  blockTimeMin: number,
  estimatedBlockTimeMin: number | null,
  archetype = 'Executive',
  departureOffMin = 0
): { rating: number; timeScore: number } {
  let vsScore = 85
  if (landingVsFpm !== null) {
    const absVs = Math.abs(landingVsFpm)
    if (absVs <= 120) vsScore = 100
    else if (absVs <= 220) vsScore = 92
    else if (absVs <= 360) vsScore = 78
    else if (absVs <= 550) vsScore = 55
    else vsScore = 25
  }

  let gScore = 90
  if (landingGForce !== null) {
    if (landingGForce <= 1.10) gScore = 100
    else if (landingGForce <= 1.28) gScore = 90
    else if (landingGForce <= 1.55) gScore = 75
    else if (landingGForce <= 1.95) gScore = 50
    else gScore = 20
  }

  let timeScore = 90
  if (estimatedBlockTimeMin !== null && estimatedBlockTimeMin > 0) {
    const lateMin = blockTimeMin - estimatedBlockTimeMin
    if (lateMin < 0) timeScore = 100 + Math.min(15, Math.round(-lateMin / 2))
    else if (lateMin <= 5) timeScore = 100
    else if (lateMin <= 15) timeScore = 85
    else if (lateMin <= 30) timeScore = 65
    else if (lateMin <= 45) timeScore = 45
    else timeScore = 25
  }

  const off = Math.abs(departureOffMin)
  if (off > 0) timeScore = Math.max(25, Math.min(100, timeScore) - (off <= 10 ? 15 : off <= 20 ? 30 : off <= 40 ? 50 : 70))

  let rating = 90
  if (archetype === 'Nervous Flyer') {
    rating = gScore * 0.6 + vsScore * 0.3 + timeScore * 0.1
  } else if (archetype === 'Celebrity') {
    rating = vsScore * 0.4 + gScore * 0.35 + timeScore * 0.25
  } else {
    rating = timeScore * 0.5 + vsScore * 0.25 + gScore * 0.25
  }

  return { rating: Math.round(Math.min(100, rating) * 10) / 10, timeScore }
}
