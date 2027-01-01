# AGENTS.md

Consult [GLOSSARY.md](GLOSSARY.md) when naming timeline phases, globe layers, or trip domain terms.

- Keep Flyby 100% client-side with locally bundled assets (no backend, no remote runtime textures or geocoding APIs) so it stays free to host and WebCodecs canvas export never hits CORS tainting.

<!-- intent-skills:start -->
## Skill Loading

Use the repository’s installed Intent. If it is unavailable, report the missing dependency instead of downloading a replacement.
Before editing files for a substantial task:
- Run `pnpm exec intent list` from the workspace root to see available local skills.
- If a listed skill matches the task, run `pnpm exec intent load <package>#<skill>` before changing files.
- Use the loaded `SKILL.md` guidance while making the change.
- Monorepos: when working across packages, run the skill check from the workspace root and prefer the local skill for the package being changed.
- Multiple matches: prefer the most specific local skill for the package or concern you are changing; load additional skills only when the task spans multiple packages or concerns.
<!-- intent-skills:end -->
