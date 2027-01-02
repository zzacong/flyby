import { createFileRoute } from "@tanstack/react-router";

import App from "@/App";
import { FLYBY_SITE_URL } from "@/trip/agentPrompt";

export const Route = createFileRoute("/")({
  head: () => ({
    links: [{ rel: "canonical", href: `${FLYBY_SITE_URL}/` }],
  }),
  component: App,
});
