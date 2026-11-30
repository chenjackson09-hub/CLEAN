import type { MetadataRoute } from "next";

// The "name tag" a phone reads when someone adds Cindy to their Home Screen. Served at
// /manifest.webmanifest (public in middleware.ts — the phone fetches it before anyone signs in).
// The icons in public/icons are the mark (public/brand/cindy-open-middle.svg) on cream. After changing
// them, raise the ?v= number here and in layout.tsx so phones fetch the new pictures.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Cindy",
    short_name: "Cindy",
    description: "Book verified cleaners near you.",
    start_url: "/", // "/" sends each person to their own home screen
    scope: "/",
    display: "standalone", // opens full screen, no browser bar
    background_color: "#F3EEE4", // brand cream: the colour behind the app while it starts
    theme_color: "#ffffff", // the phone's top status bar matches the white header
    icons: [
      { src: "/icons/icon-192.png?v=3", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png?v=3", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png?v=3", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
