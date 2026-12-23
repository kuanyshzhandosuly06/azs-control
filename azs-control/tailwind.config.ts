import type { Config } from 'tailwindcss'

const config: Config = {
  content: ['./src/**/*.{ts,tsx}', './offline/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: { 950: '#050b1e', 900: '#0a1330', 800: '#0f1b42', 700: '#17275a', 600: '#243a7a' },
        accent: { DEFAULT: '#f97316', dark: '#ea580c', soft: '#fff1e6' },
        profit: { DEFAULT: '#16a34a', soft: '#e8f8ee' },
        loss: { DEFAULT: '#dc2626', soft: '#fdecec' },
      },
      fontFamily: { sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'Arial', 'sans-serif'] },
      boxShadow: { panel: '0 8px 30px rgba(2,8,30,.25)' },
    },
  },
  plugins: [],
}
export default config
