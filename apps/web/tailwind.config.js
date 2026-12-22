/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './app/**/*.{js,ts,jsx,tsx}',
    './components/**/*.{js,ts,jsx,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        house: {
          DEFAULT: '#141019',
          raised: '#1E1724',
          sunk: '#0D0A11',
        },
        velvet: '#3B0F2E',
        bone: {
          DEFAULT: '#F1EDE6',
          dim: '#A79FAE',
          faint: '#6B6273',
        },
        brass: {
          DEFAULT: '#C8952E',
          bright: '#E8B84B',
          sunk: '#8A6414',
        },
        seat: {
          mine: '#6FD6B6',
          gone: '#4A4152',
          taken: '#E2574C',
        },
        status: {
          ok: '#6FD6B6',
          warn: '#E8B84B',
          danger: '#E2574C',
        },
      },
      fontFamily: {
        marquee: ['var(--font-fraunces)', 'Fraunces', 'serif'],
        interface: ['var(--font-archivo)', 'Archivo', 'sans-serif'],
        register: ['var(--font-martian)', 'Martian Mono', 'monospace'],
      },
      borderRadius: {
        hw: '2px',
        sf: '14px',
      },
    },
  },
  plugins: [],
};
