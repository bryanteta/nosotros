/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./App.tsx', './src/**/*.{ts,tsx}'],
  presets: [require('nativewind/preset')],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        paper: { DEFAULT: '#F3F7F6', dark: '#02050B' },
        card: { DEFAULT: '#FFFFFF', dark: '#0A1319' },
        ink: { DEFAULT: '#14211F', dark: '#F1F5F7' },
        muted: { DEFAULT: '#64787A', dark: '#8F9AA3' },
        line: { DEFAULT: '#DCE7E6', dark: '#242C32' },
        teal: { DEFAULT: '#4F9A98', deep: '#2F6E6C', soft: '#DDEEED', 'soft-dark': '#0C2622', dark: '#3FA595', fill: '#19675A' },
        coral: { DEFAULT: '#E26D74', soft: '#FBE3E4', 'soft-dark': '#2C1115', dark: '#FD6B6E' },
        // Solo modo oscuro
        bar: { dark: '#03090C' },
        raised: { dark: '#0F1A1A', line: '#2A3A3A' },
        arrived: { dark: '#003420', line: '#275548' },
        outside: { dark: '#631717', line: '#7C3C3E' },
      },
      fontFamily: {
        display: ['Fraunces_600SemiBold'],
        'display-bold': ['Fraunces_700Bold'],
      },
    },
  },
  plugins: [],
};
