import React from 'react'

function hashString(str: string): number {
  let hash = 0
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i)
    hash |= 0
  }
  return Math.abs(hash)
}

const TINTS = ['var(--sl-blue)', 'var(--sl-green)', 'var(--sl-steel)', 'var(--sl-purple)', 'var(--sl-amber)', 'var(--sl-tx-3)']

export function ClientAvatar({ name, size = 52, className = '' }: { name: string; size?: number; className?: string }) {
  const tint = TINTS[hashString(name || 'Client') % TINTS.length]
  const initials = name.split(' ').filter(Boolean).map(p => p[0]).join('').slice(0, 2).toUpperCase()
  return (
    <div
      aria-hidden
      className={`flex items-center justify-center rounded-md flex-shrink-0 font-sans font-semibold ${className}`}
      style={{
        width: size, height: size,
        fontSize: Math.max(11, Math.round(size * 0.36)),
        color: tint,
        background: 'var(--sl-surface-overlay)',
        border: `1px solid color-mix(in srgb, ${tint} 34%, transparent)`,
      }}
    >
      {initials}
    </div>
  )
}
