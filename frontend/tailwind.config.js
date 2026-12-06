/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        ev: {
          bg: "#0B1120",
          card: "#151E2E",
          border: "#2C3A50",
          accent: "#38BDF8",
          text: "#F1F5F9",
          muted: "#94A3B8",
          success: "#10B981",
          warning: "#F59E0B",
          danger: "#EF4444",
        }
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'Consolas', 'monospace'],
      },
      animation: {
        'pulse-fast': 'pulse 1s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        'hazard': 'hazard 0.7s infinite alternate',
      },
      keyframes: {
        hazard: {
          '0%': { opacity: '0.2' },
          '100%': { opacity: '1' },
        }
      }
    },
  },
  plugins: [],
}
