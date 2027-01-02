import { TanStackDevtools } from "@tanstack/react-devtools";
import { HeadContent, Scripts, createRootRoute } from "@tanstack/react-router";
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools";
import { Analytics } from "@vercel/analytics/react";
import type { ReactNode } from "react";

import { TRIP_STORAGE_KEY } from "@/store/useTripStore";

import appCss from "@/index.css?url";

const SITE_URL = "https://flyby.zzacong.com";
const SITE_TITLE = "Flyby — Turn Trips Into Reel-Ready Flight Videos";
const SITE_DESCRIPTION =
  "Flyby is the free browser video maker that turns your travel route into a 9:16 Instagram Reel on a 3D globe. Add your stops, watch the flight, and export MP4 — no sign-up, no uploads.";
const OG_IMAGE_ALT =
  "Flyby — Your trips, Reel-ready. Turn your route into a 9:16 globe flight video for Instagram Reels.";

// Runs before first paint so a share link or saved trip never flashes the SSR default stops.
// Only the studio ("/") resolves trips, so other routes should never wait on this class.
const BOOT_VISIBILITY_SCRIPT = `(function(){if(location.pathname!=="/")return;var hide=false;try{var p=new URLSearchParams(location.search);if(p.has("trip")||p.has("stops"))hide=true}catch(e){}try{if(localStorage.getItem(${JSON.stringify(TRIP_STORAGE_KEY)}))hide=true}catch(e){}if(hide)document.documentElement.classList.add("trip-link-booting")})()`;

const structuredData = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "Flyby",
  url: SITE_URL,
  description:
    "Free browser video maker that turns your travel route into a 9:16 Instagram Reel on a 3D globe — no account, no uploads.",
  applicationCategory: "MultimediaApplication",
  operatingSystem: "Web",
  browserRequirements: "Requires a WebGL-capable modern browser.",
  isAccessibleForFree: true,
  offers: {
    "@type": "Offer",
    price: "0",
    priceCurrency: "USD",
  },
  featureList: [
    "Free browser video maker",
    "Instagram Reel-ready 9:16 vertical videos",
    "3D globe flight animations",
    "MP4 export with WebCodecs",
    "No account and no uploads",
  ],
};

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover",
      },
      { name: "color-scheme", content: "light" },
      { title: SITE_TITLE },
      { name: "description", content: SITE_DESCRIPTION },
      { name: "theme-color", content: "#C9E9FF" },
      { property: "og:type", content: "website" },
      { property: "og:title", content: SITE_TITLE },
      { property: "og:description", content: SITE_DESCRIPTION },
      { property: "og:url", content: SITE_URL },
      { property: "og:image", content: `${SITE_URL}/og-image.png` },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:image:alt", content: OG_IMAGE_ALT },
      { property: "og:site_name", content: "Flyby" },
      { property: "og:locale", content: "en_US" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: SITE_TITLE },
      { name: "twitter:description", content: SITE_DESCRIPTION },
      { name: "twitter:image", content: `${SITE_URL}/og-image.png` },
      { name: "twitter:image:alt", content: OG_IMAGE_ALT },
      { "script:ld+json": structuredData },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
      { rel: "apple-touch-icon", sizes: "180x180", href: "/apple-touch-icon.png" },
    ],
  }),
  shellComponent: RootDocument,
});

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
        <script dangerouslySetInnerHTML={{ __html: BOOT_VISIBILITY_SCRIPT }} />
      </head>
      <body>
        {children}
        <TanStackDevtools
          config={{
            position: "bottom-right",
          }}
          plugins={[
            {
              name: "Tanstack Router",
              render: <TanStackRouterDevtoolsPanel />,
            },
          ]}
        />
        <Analytics />
        <Scripts />
      </body>
    </html>
  );
}
