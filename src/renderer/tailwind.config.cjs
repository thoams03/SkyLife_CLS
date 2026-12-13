const { join } = require('path')

const v = name => `rgb(var(--c-${name}) / <alpha-value>)`
const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]
const hue = name => Object.fromEntries(SHADES.map(n => [n, v(name)]))
const graphite = {
  50: v('ink'), 100: v('ink'), 200: v('ink'), 300: v('ink2'), 400: v('ink3'), 500: v('ink3'),
  600: v('ink4'), 700: v('hover'), 800: v('overlay'), 900: v('raised'), 950: v('base')
}
const accent = hue('accent'), good = hue('good'), warn = hue('warn'), bad = hue('bad'), info = hue('info'), plum = hue('plum')

module.exports = {
  content: [join(__dirname, 'index.html'), join(__dirname, 'src/**/*.{js,ts,jsx,tsx}')],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        surface: {
          base: 'var(--sl-surface-base)',
          raised: 'var(--sl-surface-raised)',
          overlay: 'var(--sl-surface-overlay)',
          hover: 'var(--sl-surface-hover)',
          active: 'var(--sl-surface-active)',
          rail: 'var(--sl-surface-rail)'
        },
        content: {
          primary: 'var(--sl-tx-1)',
          secondary: 'var(--sl-tx-2)',
          tertiary: 'var(--sl-tx-3)',
          ghost: 'var(--sl-tx-4)'
        },
        line: { dim: 'var(--sl-wire-dim)', DEFAULT: 'var(--sl-wire-base)', bright: 'var(--sl-wire-bright)' },
        brass: { ...accent, DEFAULT: 'var(--sl-blue)' },
        cerulean: { DEFAULT: 'var(--sl-blue)', dim: 'var(--sl-blue-dim)', bright: 'var(--sl-blue)' },
        gilt: { DEFAULT: 'var(--sl-gold)', light: 'var(--sl-gold)', bright: 'var(--sl-gold)' },
        live: { DEFAULT: 'var(--sl-green)', dim: 'var(--sl-green)' },
        caution: { DEFAULT: 'var(--sl-amber)' },
        critical: { DEFAULT: 'var(--sl-red)' },
        accent: { DEFAULT: v('accent'), dark: v('accent'), light: v('accent') },
        gold: { DEFAULT: v('accent'), light: v('accent') },

        white: v('ink'),
        black: '#050A12',
        slate: graphite, gray: graphite, zinc: graphite, neutral: graphite, stone: graphite, sky: graphite,
        blue: accent, indigo: accent, cyan: info, teal: good,
        emerald: good, green: good, lime: good,
        amber: warn, yellow: warn, orange: warn,
        red: bad, rose: bad, pink: bad,
        purple: plum, violet: plum, fuchsia: plum
      },

      fontFamily: {
        sans: ['var(--sl-font)'],
        mono: ['var(--sl-font)'],
        display: ['var(--sl-font)'],
        serif: ['var(--sl-font)']
      },

      fontSize: {
        label: ['max(11px,0.6875rem)', { lineHeight: '1.35', letterSpacing: '0.01em' }],
        caption: ['0.75rem', { lineHeight: '1.45' }],
        'data-sm': ['0.75rem', { lineHeight: '1.2' }],
        data: ['0.8125rem', { lineHeight: '1.25' }],
        'data-lg': ['1rem', { lineHeight: '1.15' }],
        'data-xl': ['1.375rem', { lineHeight: '1.05', letterSpacing: '-0.01em' }],
        'data-2xl': ['1.875rem', { lineHeight: '1.0', letterSpacing: '-0.02em' }]
      },

      borderRadius: { xs: 'var(--sl-radius-xs)', md: 'var(--sl-radius-sm)', lg: 'var(--sl-radius-sm)', xl: 'var(--sl-radius)', '2xl': 'var(--sl-radius)', '3xl': 'var(--sl-radius)' },

      boxShadow: {
        sm: 'none', DEFAULT: 'none', md: 'none',
        lg: '0 12px 32px rgba(8,7,6,0.45)', xl: '0 12px 32px rgba(8,7,6,0.45)', '2xl': '0 16px 40px rgba(8,7,6,0.5)',
        tile: 'none',
        'tile-lg': '0 12px 32px rgba(8,7,6,0.45)',
        cerulean: 'none',
        gilt: 'none',
        'inset-top': 'none'
      },

      animation: {
        'fade-in': 'fadeIn 0.18s cubic-bezier(0.22,1,0.36,1) both',
        'slide-up': 'slideUp 0.22s cubic-bezier(0.22,1,0.36,1) both',
        'slide-in-left': 'slideInLeft 0.2s cubic-bezier(0.22,1,0.36,1) both',
        'pulse-slow': 'pulse 3s cubic-bezier(0.4,0,0.6,1) infinite',
        'pulse-live': 'pulseLive 2s ease-in-out infinite',
        shimmer: 'shimmer 2.2s linear infinite'
      },
      keyframes: {
        fadeIn: { '0%': { opacity: '0' }, '100%': { opacity: '1' } },
        slideUp: { '0%': { transform: 'translateY(6px)', opacity: '0' }, '100%': { transform: 'translateY(0)', opacity: '1' } },
        slideInLeft: { '0%': { transform: 'translateX(-6px)', opacity: '0' }, '100%': { transform: 'translateX(0)', opacity: '1' } },
        pulseLive: { '0%,100%': { opacity: '1' }, '50%': { opacity: '0.45' } },
        shimmer: { '0%': { opacity: '0.5' }, '50%': { opacity: '1' }, '100%': { opacity: '0.5' } }
      }
    }
  },
  plugins: []
}
