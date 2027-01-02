export const FLYBY_SITE_URL = "https://flyby.zzacong.com";

export function buildAgentPrompt(origin: string = FLYBY_SITE_URL): string {
  const base = origin.replace(/\/+$/, "");

  return `Turn my trip into a Flyby share link.

Only use stops I've shared in this conversation—never pull trips from saved memory or other chats, and never invent stops. If I haven't shared my stops in this chat yet, ask me for them (plus optional month/year dates, title, and daylight/night look) before generating anything.

Link format:
${base}/?trip=<base64url(UTF-8 JSON, no "=" padding)>

Example JSON:
{"v":1,"title":"Iberian Summer","theme":"daylight","pace":"normal","fps":30,"resolution":"1080p","stops":[{"place":"Lisbon, Portugal","month":3,"year":2026},{"place":"Tokyo, Japan"}]}

Rules:
- Strict schema: only use the keys shown above (plus optional top-level "speedScale" 0.5-4). Do not add extra keys (no notes, days, lat/lng, etc.). Only "stops" (and each stop's "place") are required; all other fields are optional.
- Values: title <= 80 chars; theme "daylight" | "night"; pace "snappy" | "normal" | "cinematic"; fps 30 | 60; resolution "1080p" | "1440p"; month 1-12; year 1900-2100.
- Places: if you can fetch ${base}/places.json, look up and use the exact "id" (e.g. "city:pt:lisbon", "country:jp"). Otherwise use "City, Country" or a country name (stick to major cities or countries; unknown places are rejected).
- Encoding: if you have a code/shell tool, base64url-encode the minified JSON with code (never by hand) and reply with only the finished ${base}/?trip=... link. If you cannot run code, reply with only the raw JSON so I can paste it into Flyby's Share / import dialog.`;
}
