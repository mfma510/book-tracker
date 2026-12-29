import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "BookTracker — Super Book Scanner & Library",
    short_name: "BookTracker",
    description:
      "Scan book ISBN barcodes, spot duplicates before buying, and level up your home library!",
    start_url: "/",
    display: "standalone",
    background_color: "#dff4ff",
    theme_color: "#e60012",
    orientation: "portrait",
    icons: [
      {
        src: "/icons/icon-192.svg",
        sizes: "192x192",
        type: "image/svg+xml",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.svg",
        sizes: "512x512",
        type: "image/svg+xml",
        purpose: "maskable",
      },
    ],
  };
}
