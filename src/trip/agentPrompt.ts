export const FLYBY_SITE_URL = "https://flyby.zzacong.com";

export function buildAgentPrompt(origin: string = FLYBY_SITE_URL): string {
  const base = origin.replace(/\/+$/, "");

  return `Turn my itinerary into a Flyby share link.

My itinerary:
- <stop, optional month and year>
- <stop, optional month and year>

Flyby link format: ${base}/?trip=<base64url(JSON)>
The JSON before encoding looks like:
{"v":1,"title":"Iberian Summer","theme":"daylight","pace":"normal","fps":30,"resolution":"1080p","stops":[{"place":"Lisbon, Portugal","month":3,"year":2026},{"place":"Tokyo, Japan"}]}

Rules:
- Use place names as "City, Country" (for example "Lisbon, Portugal") or ids from ${base}/places.json (for example "city:pt:lisbon" or "country:jp"). If a city name is ambiguous, include its country or use the id.
- title is up to 80 characters. theme is "daylight" or "night". pace is "snappy", "normal", or "cinematic". fps is 30 or 60. resolution is "1080p" or "1440p". All fields except stops are optional.
- Each stop has a "place" plus optional month (1-12) and year (1900-2100). speedScale (0.5-4) can override the pace preset.
- Base64url-encode the UTF-8 JSON without padding and put it in the "trip" query parameter.
- Reply with only the finished ${base}/?trip=... link. Do not use the old ?stops= link format. Everything lives in the link; there is no server or upload.`;
}
