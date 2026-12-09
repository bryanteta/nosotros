/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./App.tsx', './src/**/*.{ts,tsx}'],
  presets: [require('nativewind/preset')],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        paper: { DEFAULT: '#F3F7F6', dark: '#0E1515' },
        card: { DEFAULT: '#FFFFFF', dark: '#162020' },
        ink: { DEFAULT: '#14211F', dark: '#E6EFEE' },
        muted: { DEFAULT: '#64787A', dark: '#8EA3A3' },
        line: { DEFAULT: '#DCE7E6', dark: '#243232' },
        teal: { DEFAULT: '#4F9A98', deep: '#2F6E6C', soft: '#DDEEED', 'soft-dark': '#1D3332' },
        coral: { DEFAULT: '#E26D74', soft: '#FBE3E4', 'soft-dark': '#3A2224' },
      },
      fontFamily: {
        display: ['Fraunces_600SemiBold'],
        'display-bold': ['Fraunces_700Bold'],
      },
    },
  },
  plugins: [],
};
