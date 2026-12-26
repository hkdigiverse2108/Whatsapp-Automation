/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          primary: '#075E54',
          secondary: '#128C7E',
          accent: '#25D366',
          dark: '#0B1220',
          surface: '#111A2E',
          light: '#F5F7FA',
        },
      },
      fontFamily: {
        sans: ['Inter', 'Manrope', 'system-ui', '-apple-system', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 3px rgba(15, 23, 42, 0.06), 0 1px 2px rgba(15, 23, 42, 0.04)',
        'card-dark': '0 1px 3px rgba(0, 0, 0, 0.35)',
      },
    },
  },
  plugins: [],
}
