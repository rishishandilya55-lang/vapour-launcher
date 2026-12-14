/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: ["class"],
  future: { hoverOnlyWhenSupported: true },
  content: [
    "./*.html",
    "./src/**/*.{js,ts,jsx,tsx}",
    "*.{js,ts,jsx,tsx,mdx}",
    "app/**/*.{ts,tsx}",
    "components/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        norisk: {
          DEFAULT: "#E4E4E7",
          light: "#FFFFFF",
          dark: "#52525B",
        },
        vapour: {
          bg: "#07080B",
          surface: "#11131A",
          blue: "#3E8BFF",
          blueLight: "#8FB8FF",
          blueDark: "#1F5FD0",
          cyan: "#8FB8FF",
          violet: "#A1A1AA",
          mist: "#E4E4E7",
        },
        panel: {
          DEFAULT: "#111216",
          light: "#18191F",
          border: "rgba(255, 255, 255, 0.10)",
        },
        dark: "#08090B",
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      fontFamily: {
        smallcaps: ["SmallCaps", "monospace"],
        minecraft: ["MinecraftTen", "sans-serif"],
      },
      backgroundImage: {
        "gradient-radial": "radial-gradient(var(--tw-gradient-stops))",
      },
      animation: {
        float: "float 3s ease-in-out infinite",
        pulse: "pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite",
        indeterminate: "indeterminate 1.4s ease-in-out infinite",
      },
      keyframes: {
        float: {
          "0%, 100%": { transform: "translateY(0)" },
          "50%": { transform: "translateY(-10px)" },
        },
        indeterminate: {
          "0%": { transform: "translateX(-100%)" },
          "100%": { transform: "translateX(300%)" },
        },
      },
      boxShadow: {
        glow: "0 0 18px rgba(56, 189, 248, 0.32)",
        "glow-lg": "0 0 32px rgba(56, 189, 248, 0.35), 0 0 48px rgba(129, 140, 248, 0.22)",
        "inner-glow": "inset 0 0 14px rgba(56, 189, 248, 0.28)",
        "vapour-card": "0 20px 50px -24px rgba(0, 0, 0, 0.85), inset 0 1px 0 rgba(255, 255, 255, 0.06)",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
};
