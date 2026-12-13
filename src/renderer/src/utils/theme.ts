export function applyCompanyTheme(accentColor?: string | null) {
  const root = document.documentElement
  const hex = accentColor?.trim()
  if (hex && /^#?[0-9a-f]{3}([0-9a-f]{3})?$/i.test(hex)) {
    const full = hex.startsWith('#') ? hex : `#${hex}`
    root.style.setProperty('--sl-livery', full)
    root.style.setProperty('--sl-livery-ink', inkOn(full))
  } else {
    root.style.removeProperty('--sl-livery')
    root.style.removeProperty('--sl-livery-ink')
  }
}

export function inkOn(hex?: string | null) {
  const h = (hex ?? '').replace('#', '')
  const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h
  const n = parseInt(full, 16)
  if (full.length !== 6 || isNaN(n)) return '#1B1916'
  const lin = (c: number) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255)
  return L > 0.22 ? '#1B1916' : '#F3EEE6'
}
