# Project memory

## Product intent & audience

- **FrameLine** — a web app for drafting an AI narration script, auto-generating a storyboard of scenes, picking a voice, and exporting a short video.
- Audience appears to be creators/students/small teams making short videos without production tools.

## Brand personality & voice

- UI uses a **dark amber** theme (observed while building the settings modal).

## Visual design & UX direction

- App has a top bar/header with action buttons; settings entry point lives there as an icon-button ("Add API Key"), which becomes a plain "Settings" button once a key is saved.
- Modal pattern: paste field with show/hide toggle, save, "Test Key" verification, and "Remove" actions; matches the dark amber theme.

## Decisions, constraints & rationale

- **Gemini key is stored client-side only** (browser local storage) and sent per-request via a header to AI endpoints; never persisted in a database or on the server. Chosen for zero server-side secret storage.
- Added a server `/api/verify-key` endpoint for the "Test Key" flow; server accepts the key header and threads a keyed client through text and speech helpers.
- Consequence accepted: clearing browser data or switching devices requires re-entering the key.
- Project files live in a **subfolder** rather than repo root — setup must account for this.
- Pinned **esbuild** conflicted with Vite; updated esbuild to a compatible version.
- Server is an **Express app with Vite middleware**; dev server starts automatically in the preview.
- Verified: dependency install, type check, and clean production build.

## Open questions & assumptions

- Key must be supplied via the in-app settings modal (never in code or memory); assume per-user keys, no server-side fallback.
- Not yet seen: export formats/lengths, whether users persist projects between sessions, broader design system beyond dark amber.