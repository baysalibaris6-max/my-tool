# Project memory

## Product intent & audience

- **FrameLine** — a web app for drafting an AI narration script, auto-generating a storyboard of scenes, picking a voice, and exporting a short video.
- Audience appears to be creators/students/small teams making short videos without production tools.

## Brand personality & voice

- Not yet observed; product name suggests a clean, creative-tool identity.

## Visual design & UX direction

- Not yet observed (only ran/build verification this turn).

## Decisions, constraints & rationale

- Project files live in a **subfolder** rather than repo root — initial install/setup must account for this.
- Pinned **esbuild** version conflicted with Vite; updated esbuild to a compatible version to resolve.
- Server is an **Express app with Vite middleware**; the dev server starts automatically in the preview (no manual launch needed).
- Verified: dependency install, compile with no errors, and clean production build.

## Open questions & assumptions

- AI features (script drafting, storyboarding, voiceover generation) depend on a **Gemini API key**, which must be added via the app's secret settings if missing/invalid — keep keys only in secure storage, never in code or memory.
- Not yet seen: UI design details, target export formats/lengths, whether users persist projects between sessions.