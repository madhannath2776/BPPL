import type { Config } from 'tailwindcss'

const config: Config = {
  darkMode: ['class'],
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        stadium: {
          navy: '#060A13',
          deep: '#0B1221',
          surface: '#111A2E',
          charcoal: '#172136',
          border: '#23304C',
        },
        gold: {
          300: '#FDE68A',
          400: '#FBBF24',
          500: '#F59E0B',
          600: '#D97706',
        },
        pitch: {
          400: '#34D399',
          500: '#10B981',
          600: '#059669',
        },
        crimson: {
          400: '#F87171',
          500: '#EF4444',
          600: '#DC2626',
        },
      },
      fontFamily: {
        display: ['"Chakra Petch"', 'Inter', 'system-ui', 'sans-serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'monospace'],
      },
      boxShadow: {
        stadium: '0 20px 50px -12px rgba(0, 0, 0, 0.75)',
        'gold-glow': '0 0 28px rgba(245, 158, 11, 0.28)',
        'pitch-glow': '0 0 24px rgba(16, 185, 129, 0.25)',
      },
      keyframes: {
        'floodlight-pulse': {
          '0%, 100%': { opacity: '0.45' },
          '50%': { opacity: '0.85' },
        },
      },
      animation: {
        floodlight: 'floodlight-pulse 4s ease-in-out infinite',
      },
    },
  },
  plugins: [],
}

export default config
