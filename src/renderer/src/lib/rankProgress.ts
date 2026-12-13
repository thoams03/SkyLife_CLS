import type { Career } from '../types'

export interface RankTier {
  rank: string
  minHours: number
}

export const RANK_LADDER: RankTier[] = [
  { rank: 'First Officer',        minHours: 0    },
  { rank: 'Senior First Officer', minHours: 250  },
  { rank: 'Captain',              minHours: 750  },
  { rank: 'Chief Pilot',          minHours: 2000 },
]

export interface RankProgress {
  current: RankTier
  next: RankTier | null
  progress: number
  hoursToGo: number
}

export function getRankProgress(career: Career): RankProgress {
  const hours = career.total_block_hours
  let currentIdx = 0
  for (let i = 0; i < RANK_LADDER.length; i++) {
    if (hours >= RANK_LADDER[i].minHours) currentIdx = i
  }
  const current = RANK_LADDER[currentIdx]
  const next = RANK_LADDER[currentIdx + 1] ?? null
  if (!next) return { current, next: null, progress: 1, hoursToGo: 0 }
  const progress = Math.min(1, (hours - current.minHours) / (next.minHours - current.minHours))
  const hoursToGo = Math.max(0, next.minHours - hours)
  return { current, next, progress, hoursToGo }
}
