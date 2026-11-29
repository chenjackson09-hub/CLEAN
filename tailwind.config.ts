import type { Config } from "tailwindcss";

// Colours, corners and shadows are CSS variables (defined in app/globals.css), so the brand look is
// set in one place and the admin panel can keep its own.
const SHADES = ["50", "100", "200", "300", "400", "500", "600", "700", "800", "900", "950"];
const ramp = (family: string) =>
  Object.fromEntries(SHADES.map((s) => [s, `rgb(var(--c-${family}-${s}) / <alpha-value>)`]));
const color = (name: string) => `rgb(var(--c-${name}) / <alpha-value>)`;

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        gray: ramp("gray"),
        blue: ramp("blue"),
        green: ramp("green"),
        emerald: ramp("emerald"),
        amber: ramp("amber"),
        orange: ramp("orange"),
        red: ramp("red"),
        primary: { DEFAULT: color("primary"), hover: color("primary-hover") },
        field: color("field"),
        cream: color("cream"),
      },
      // A filled "blue" button is a main action, which is navy. Blue text and tints stay blue.
      backgroundColor: { blue: { 600: color("primary"), 700: color("primary-hover") } },
      borderColor: { blue: { 600: color("primary") } },
      fontFamily: { sans: ["var(--font-body)"] },
      borderRadius: { xl: "var(--radius-xl)", "2xl": "var(--radius-2xl)", "3xl": "var(--radius-3xl)" },
      boxShadow: {
        sm: "var(--shadow-sm)",
        DEFAULT: "var(--shadow)",
        md: "var(--shadow-md)",
        lg: "var(--shadow-lg)",
        xl: "var(--shadow-xl)",
        "2xl": "var(--shadow-2xl)",
      },
    },
  },
  plugins: [],
};
export default config;
