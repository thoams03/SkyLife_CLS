import React from 'react'
import { Minus, Square, X } from 'lucide-react'

interface TitleBarProps {
  title?: string
  showLogo?: boolean
  children?: React.ReactNode
}

function WinButton({ label, onClick, danger, children }: {
  label: string; onClick: () => void; danger?: boolean; children: React.ReactNode
}) {
  return (
    <button
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`w-11 h-full flex items-center justify-center text-content-tertiary transition-colors
        ${danger ? 'hover:bg-[var(--sl-red)] hover:text-[var(--sl-surface-base)]' : 'hover:bg-surface-hover hover:text-content-primary'}`}
    >
      {children}
    </button>
  )
}

export function WindowControls() {
  return (
    <div className="app-no-drag flex items-stretch h-full">
      <WinButton label="Minimise" onClick={() => window.skylife.window.minimize()}><Minus size={14} /></WinButton>
      <WinButton label="Maximise" onClick={() => window.skylife.window.maximize()}><Square size={11} /></WinButton>
      <WinButton label="Close" danger onClick={() => window.skylife.window.close()}><X size={15} /></WinButton>
    </div>
  )
}

export function Wordmark() {
  return (
    <span className="wordmark">
      SkyLife
    </span>
  )
}

export default function TitleBar({ title, showLogo = true, children }: TitleBarProps) {
  return (
    <header
      className="app-drag flex items-center h-11 pl-4 flex-shrink-0 border-b border-line-dim bg-surface-rail"
    >
      <div className="flex items-center gap-3 min-w-0">
        {showLogo && <Wordmark />}
        {title && <span className="text-[0.8125rem] text-content-tertiary truncate">{title}</span>}
      </div>
      <div className="flex-1 flex items-center justify-end gap-3 pr-2 min-w-0">{children}</div>
      <WindowControls />
    </header>
  )
}
