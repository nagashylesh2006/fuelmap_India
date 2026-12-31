/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          950: '#071527',
          900: '#0B1F3A',
          800: '#102A43',
          700: '#1D3E61',
          600: '#2E557D',
        },
        signal: {
          DEFAULT: '#00A86B',
          hover: '#008F5A',
          soft: '#E6F7F0',
        },
        fuel: {
          petrol: '#D97706',
          diesel: '#334155',
          ev: '#059669',
          cng: '#0284C7',
          hydrogen: '#0D9488',
        },
        surface: {
          canvas: 'var(--bg-canvas)',
          panel: 'var(--bg-panel)',
          subtle: 'var(--bg-subtle)',
        },
        line: {
          DEFAULT: 'var(--border-line)',
          strong: 'var(--border-strong)',
        },
        ink: {
          DEFAULT: 'var(--text-primary)',
          muted: 'var(--text-muted)',
          faint: 'var(--text-faint)',
        },
      },
      fontFamily: {
        sans: [
          '"IBM Plex Sans"',
          '"Noto Sans Devanagari"',
          '"Noto Sans Tamil"',
          '"Noto Sans Telugu"',
          '"Noto Sans Kannada"',
          '"Noto Sans Malayalam"',
          '"Noto Sans Bengali"',
          'system-ui',
          'sans-serif',
        ],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
};
