import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Vantline",
    short_name: "Vantline",
    description: "Live markets on every game, on Solana.",
    start_url: "/markets",
    display: "standalone",
    background_color: "#07060d",
    theme_color: "#07060d",
    icons: [
      { src: "/brand/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/brand/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
