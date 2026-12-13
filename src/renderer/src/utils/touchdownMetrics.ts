export interface TouchdownMetricResult {
  vsLabel: string
  vsRatingPct: number
  vsColor: string
  vsFaint: string
  vsBorder: string
  gLabel: string
  gRatingPct: number
  gColor: string
  overallScore: number
}

export function getTouchdownMetrics(vsFpm: number | null, gForce: number | null): TouchdownMetricResult {
  if (vsFpm == null) {
    return {
      vsLabel: '—',
      vsRatingPct: 100,
      vsColor: 'var(--sl-tx-3)',
      vsFaint: 'rgb(var(--c-ink) / 0.04)',
      vsBorder: 'var(--sl-wire-dim)',
      gLabel: '—',
      gRatingPct: 100,
      gColor: 'var(--sl-tx-3)',
      overallScore: 100
    }
  }

  const absVs = Math.abs(vsFpm)

  let vsLabel = 'Greaser'
  let vsRatingPct = 100
  let vsColor = 'var(--sl-green)'
  let vsFaint = 'var(--sl-green-faint)'
  let vsBorder = 'var(--sl-green-border)'

  if (absVs <= 120) {
    vsLabel = 'Greaser'
    vsRatingPct = 100
    vsColor = 'var(--sl-green)'
  } else if (absVs <= 220) {
    vsLabel = 'Smooth'
    vsRatingPct = 92
    vsColor = 'var(--sl-green)'
  } else if (absVs <= 360) {
    vsLabel = 'Firm'
    vsRatingPct = 78
    vsColor = 'var(--sl-amber)'
    vsFaint = 'var(--sl-amber-faint)'
    vsBorder = 'var(--sl-amber-border)'
  } else if (absVs <= 550) {
    vsLabel = 'Hard'
    vsRatingPct = 55
    vsColor = 'var(--sl-red)'
    vsFaint = 'var(--sl-red-faint)'
    vsBorder = 'var(--sl-red-border)'
  } else {
    vsLabel = 'Severe'
    vsRatingPct = 25
    vsColor = 'var(--sl-red)'
    vsFaint = 'var(--sl-red-faint)'
    vsBorder = 'var(--sl-red-border)'
  }

  const g = gForce ?? 1.0
  let gLabel = 'Silky Soft'
  let gRatingPct = 100
  let gColor = 'var(--sl-green)'

  if (g <= 1.10) {
    gLabel = 'Silky Soft'
    gRatingPct = 100
    gColor = 'var(--sl-green)'
  } else if (g <= 1.28) {
    gLabel = 'Gentle'
    gRatingPct = 90
    gColor = 'var(--sl-green)'
  } else if (g <= 1.55) {
    gLabel = 'Firm'
    gRatingPct = 75
    gColor = 'var(--sl-amber)'
  } else if (g <= 1.95) {
    gLabel = 'Hard'
    gRatingPct = 50
    gColor = 'var(--sl-red)'
  } else {
    gLabel = 'Severe Impact'
    gRatingPct = 20
    gColor = 'var(--sl-red)'
  }

  const overallScore = Math.round(vsRatingPct * 0.7 + gRatingPct * 0.3)

  return {
    vsLabel,
    vsRatingPct,
    vsColor,
    vsFaint,
    vsBorder,
    gLabel,
    gRatingPct,
    gColor,
    overallScore
  }
}
