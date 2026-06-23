/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './public/**/*.html',
    './public/**/*.js',
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#eef2ff',
          100: '#e0e7ff',
          200: '#c7d2fe',
          300: '#a5b4fc',
          400: '#818cf8',
          500: '#6366f1',
          600: '#4f46e5',
          700: '#4338ca',
          800: '#3730a3',
          900: '#312e81',
        },
        page: '#F5F0EB',
        hx: {
          rose: '#E8AEAE',
          'rose-dark': '#D99E9E',
          text: '#8A7A72',
          'text-light': '#B5A8A0',
          icon: '#C8B0A8',
          'selected-bg': '#F0E0D8',
          'selected-text': '#B07060',
          'hover-bg': '#F0E4DA',
          border: '#EDE0D5',
          'border-light': '#F0E8E0',
          'header-text': '#C0B0A8',
          action: '#D09088',
        },
      },
      borderRadius: {
        card: '0.75rem',
      },
      boxShadow: {
        card: '0 1px 3px 0 rgb(0 0 0 / 0.04), 0 1px 2px -1px rgb(0 0 0 / 0.06)',
      },
    },
  },
  plugins: [],
};
