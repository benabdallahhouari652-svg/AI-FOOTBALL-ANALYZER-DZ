import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        pitch: {
          950: "#050a08",
          900: "#091310",
          850: "#0e1b17",
          800: "#132620",
          700: "#1b382f",
          600: "#15803d",
          500: "#10b981",
          400: "#34d399",
        },
        obsidian: {
          950: "#06090d",
          900: "#0b1117",
          850: "#101922",
          800: "#16222d",
          700: "#1f303e",
        },
      },
      fontFamily: {
        sans: ["var(--font-cairo)", "Segoe UI", "Tahoma", "Arial", "sans-serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "Monaco", "Consolas", "monospace"],
      },
    },
  },
  plugins: [],
};

export default config;
