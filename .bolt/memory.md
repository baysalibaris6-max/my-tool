# Project memory

## Product intent & audience

- **FrameLine** — a web app for drafting an AI narration script, auto-generating a storyboard of scenes, picking a voice, and exporting a short video.
- Audience appears to be creators/students/small teams making short videos without production tools.

## Brand personality & voice

- UI uses a **dark amber** theme (observed while building the settings modal).

## Visual design & UX direction

- Top bar/header with action buttons; settings entry point lives there as a prominent amber "Add API Key" button (becomes plain "Settings" once a key is saved), positioned near the "Create 1-Min Video" CTA.
- Lesson learned: avoid hiding button text labels at narrower widths — a previously hidden label made the key icon easy to miss; labels now stay visible, and nav links collapse instead.
- Modal pattern: paste field with show/hide toggle, save, "Test Key" verification, and "Remove" actions; matches the dark amber theme.

## Decisions, constraints & rationale

- **Gemini key is stored client-side only** (browser local storage) and sent per-request via a header to AI endpoints; never persisted in a database or on the server. Chosen for zero server-side secret storage. Never hardcode keys in code or memory; per-user keys only, no server-side fallback.
- Server `/api/verify-key` endpoint supports the "Test Key" flow; server threads a keyed client through text and speech helpers.
- Accepted consequence: clearing browser data or switching devices requires re-entering the key.
- Project files live in a **subfolder** rather than repo root — setup must account for this.
- Pinned **esbuild** conflicted with Vite; updated esbuild to a compatible version.
- Server is an **Express app with Vite middleware**; dev server starts automatically in the preview.
- Verified: dependency install, type check, and clean production build.

## Open questions & assumptions

- Not yet seen: export formats/lengths, whether users persist projects between sessions, broader design system beyond dark amber.