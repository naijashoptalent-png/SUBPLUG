/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // The logo greens. Kept as-is so the brand stays recognisable.
        brand: {
          50: '#f4fae8',
          100: '#e3f5bf',
          200: '#cbed88',
          300: '#afe051',
          400: '#96ca32',
          500: '#78ad1d',
          600: '#5e8b15',
          700: '#486d12',
          800: '#36530f',
          900: '#263d0d',
          950: '#14270a',
        },
        // Highlighter lime: used sparingly, for the one thing on a screen
        // that should catch the eye.
        volt: {
          DEFAULT: '#c8f051',
          soft: '#e4f8a6',
          deep: '#a6d12a',
        },
        // One flat, printed-looking colour per service.
        svc: {
          airtime: '#ffcd3c',
          data: '#9fd4ff',
          power: '#c8f051',
          cable: '#f6b2d0',
          bulk: '#ffb38a',
        },
        ink: 'rgb(var(--ink) / <alpha-value>)',
        muted: 'rgb(var(--muted) / <alpha-value>)',
        subtle: 'rgb(var(--subtle) / <alpha-value>)',
        surface: 'rgb(var(--surface) / <alpha-value>)',
        raised: 'rgb(var(--raised) / <alpha-value>)',
        sunken: 'rgb(var(--sunken) / <alpha-value>)',
        line: 'rgb(var(--line) / <alpha-value>)',
        contrast: 'rgb(var(--contrast) / <alpha-value>)',
        'on-contrast': 'rgb(var(--on-contrast) / <alpha-value>)',
        success: 'rgb(var(--success) / <alpha-value>)',
        warning: 'rgb(var(--warning) / <alpha-value>)',
        danger: 'rgb(var(--danger) / <alpha-value>)',
        info: 'rgb(var(--info) / <alpha-value>)',
      },
      fontFamily: {
        sans: ['"Bricolage Grotesque Variable"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['"Bricolage Grotesque Variable"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      boxShadow: {
        // Paper resting on a desk: a tight contact line plus a short, soft fall-off.
        soft: '0 1px 0 rgb(23 32 15 / 0.05), 0 6px 16px -10px rgb(23 32 15 / 0.18)',
        lift: '0 1px 0 rgb(23 32 15 / 0.06), 0 18px 40px -22px rgb(23 32 15 / 0.35)',
        // Kept for existing callers; now a crisp offset rather than a coloured glow.
        glow: '0 1px 0 rgb(23 32 15 / 0.06), 0 18px 40px -22px rgb(23 32 15 / 0.35)',
        stamp: '3px 3px 0 0 rgb(var(--ink))',
      },
      borderRadius: {
        '4xl': '1.5rem',
      },
      keyframes: {
        'fade-up': {
          from: { opacity: '0', transform: 'translateY(8px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        shimmer: {
          '100%': { transform: 'translateX(100%)' },
        },
        'pulse-soft': {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.55' },
        },
        'print-in': {
          from: { opacity: '0', transform: 'translateY(-14px) rotate(var(--tilt, 0deg))', clipPath: 'inset(0 0 100% 0)' },
          to: { opacity: '1', transform: 'translateY(0) rotate(var(--tilt, 0deg))', clipPath: 'inset(0 0 0 0)' },
        },
        draw: {
          from: { strokeDashoffset: '1' },
          to: { strokeDashoffset: '0' },
        },
      },
      animation: {
        'fade-up': 'fade-up 0.45s cubic-bezier(0.2, 0.7, 0.2, 1) both',
        shimmer: 'shimmer 1.6s infinite',
        'pulse-soft': 'pulse-soft 2.4s ease-in-out infinite',
        'print-in': 'print-in 0.9s cubic-bezier(0.2, 0.7, 0.2, 1) both',
        draw: 'draw 0.9s 0.5s cubic-bezier(0.6, 0, 0.3, 1) both',
      },
    },
  },
  plugins: [],
};
