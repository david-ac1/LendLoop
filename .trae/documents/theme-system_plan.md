# Cohesive Light/Dark Theme System Implementation Plan

## Repository Research

**The readability crash has two root causes:

1. **Mode mismatch** — `src/app/globals.css` sets `<body>` background to `#0a0a0a` via `@media (prefers-color-scheme: dark)`, but every component (`ui.tsx`, `PublicView.tsx`, `Workspace.tsx`, and the workspace views) is authored with **hardcoded light-mode utilities**: `bg-white`, `text-zinc-900`, `border-zinc-300`, `text-zinc-500`. In dark mode the body goes black while components keep dark text and light borders → near-zero contrast.
2. **Font never applied** — `layout.tsx` loads **Geist** via `next/font/google` (variables `--font-geist-sans`, `--font-geist-mono`), but `body` in `globals.css` still uses `font-family: Arial, Helvetica, sans-serif`, so the loaded typeface is wasted.

**Design decisions (confirmed with user):**
- Theme: **proper light + dark**, respecting `prefers-color-scheme`.
- Accent: **warm amber/ochre**.
- Approach: **semantic CSS color tokens** (`bg`, `surface`, `text`, `muted`, `border`, `accent`, `accent-fg`, plus per-status token pairs) that flip in `prefers-color-scheme: dark`. Components reference tokens, not raw `zinc-*` values, so both modes are correct automatically without `dark:` variants scattered everywhere.

**Files using Tailwind v4 (`@import "tailwindcss"` + `@theme inline`), so tokens are registered as `--color-*` CSS variables mapped in `@theme inline`.

## Files and Modules

- `src/app/globals.css`: define the token palette for both modes, register semantic colors in `@theme inline`, apply Geist to `body`, set `body` bg/text.
- `src/components/ui.tsx`: rewrite `Button`, `TextInput`, `TextArea`, `Select`, `Field`, `ErrorNote`, `StatusPill`, `TrustedBadge`, `AvailabilityBadge`, `Section`, `EmptyState`, `Loading` to use semantic tokens and amber accent.
- `src/app/layout.tsx`: update header `<header>` to use token bg/border; keep Clerk buttons/text use tokens.
- `src/components/PublicView.tsx`: swap `zinc-*` text utilities for `text-text`/`text-muted`.
- `src/components/Workspace.tsx`: tab bar, header, active tab underline to use `accent`/`border`/`muted` tokens.
- `src/components/workspace/BrowseTools.tsx`: filter chips, card border, "your listing" note, AvailabilityBadge (uses ui).
- `src/components/workspace/MyListings.tsx`: card border, edit-mode accent border, available/unavailable pill, create-form border.
- `src/components/workspace/MyRequests.tsx`: activity text colors (uses StatusPill from ui).
- `src/components/workspace/IncomingRequests.tsx`: text colors (uses StatusPill from ui).
- `src/components/workspace/AdminPanel.tsx`: list dividers, button variants (uses StatusPill from ui).

## Implementation Steps

1. **`globals.css` — token foundation**
   - Replace the `:root` + `@media (prefers-color-scheme: dark)` block with a full warm-stone + amber token set.
   - Light: `bg:#fafaf9`, `surface:#ffffff`, `text:#1c1917`, `muted:#78716c`, `border:#e7e5e4`, `accent:#d97706`, `accent-fg:#ffffff`, `accent-soft:#fef3c7`, plus `pending/approved/declined/returned` bg+fg pairs.
   - Dark: `bg:#1c1917`, `surface:#292524`, `text:#fafaf9`, `muted:#a8a29e`, `border:#44403c`, `accent:#f59e0b`, `accent-fg:#1c1917`, `accent-soft:#78350f`, plus inverted status pairs.
   - In `@theme inline`, map `--color-bg/surface/text/muted/border/accent/accent-fg/accent-soft` and status color-pair tokens; keep `--font-sans: var(--font-geist-sans)`, `--font-mono: var(--font-geist-mono)`.
   - Set `body { background: var(--bg); color: var(--text); font-family: var(--font-geist-sans), ui-sans-serif, system-ui, sans-serif; }`.

2. **`ui.tsx` — primitives on tokens**
   - `Button`: `primary` → `bg-accent text-accent-fg hover:opacity-90`; `secondary` → `border border-border bg-surface text-text hover:bg-accent-soft`; `danger` → keep red-600/red-50 (semantic red pair).
   - `TextInput/TextArea/Select`: `border-border bg-surface text-text placeholder:text-muted focus:border-accent`.
   - `Field` label: `text-muted`.
   - `ErrorNote`: red border/bg pair (kept red across modes).
   - `StatusPill`: read `pending/approved/declined/returned` bg+fg from tokens.
   - `TrustedBadge`: emerald pair (kept emerald across modes).
   - `AvailabilityBadge`: available → `border-border bg-surface text-muted`; unavailable → `border-border bg-accent-soft/30 text-muted`.
   - `Section` header border: `border-border`; title `text-text`; description `text-muted`.
   - `EmptyState`: `border-dashed border-border text-muted`.

3. **Component views — swap raw `zinc-*` for tokens**
   - `layout.tsx` header: `border-b border-border bg-surface/50`.
   - `PublicView.tsx`, `Workspace.tsx`: headings `text-text`, muted copy `text-muted`, dividers `border-border`. Tab active → `border-accent text-text`; inactive `text-muted hover:text-text`.
   - `BrowseTools.tsx`: filter chip active `bg-accent text-accent-fg border-accent`; inactive `border-border bg-surface text-muted hover:bg-accent-soft`; card `border-border bg-surface`.
   - `MyListings.tsx`: card `border-border bg-surface`; edit-mode card `border-accent`; available pill emerald pair; unavailable pill `border-border bg-accent-soft/30 text-muted`.
   - `MyRequests.tsx`, `IncomingRequests.tsx`, `AdminPanel.tsx`: text/border tokens; divider `divide-border border-border`.

4. **Verify both modes**
   - `npx tsc --noEmit` and `npm run build` pass.
   - Visually confirm light and dark by toggling OS color scheme (or browser devtools emulation) — check heading contrast, button legibility, status pill contrast in both.

## Dependencies and Considerations

- Tailwind v4 `@theme inline` requires `--color-*` naming to expose `bg-*`/`text-*`/`border-*` utilities automatically.
- `prefers-color-scheme` media query drives the flip; no `dark:` variants needed because tokens flip. If a manual toggle is desired later, the token structure supports it.
- Status/error/trusted colors stay fixed-hue pairs (amber/emerald/red) in both modes for consistent meaning.
- Geist variables `--font-geist-sans`/`--font-geist-mono` are injected by `next/font` in `layout.tsx`; `body` must reference them.

## Validation

- `npx tsc --noEmit` — exit 0.
- `npm run build` — exit 0, no Tailwind purge warnings for unknown tokens.
- Visual: in light mode, headings are stone-900 on stone-50; in dark mode, stone-50 on stone-900; accent buttons are amber with correct contrast; status pills legible in both.

## Risks

- **Token naming collision**: if `@theme inline` doesn't expose a token, the utility silently fails. Mitigation: run build and grep for any remaining raw `zinc-*`/`white` left in components to ensure full migration.
- **Accent contrast in dark mode**: amber-500 on stone-900 is fine for text; `accent-fg` (stone-900 on amber-500 button is fine.
- **Clerk components**: `SignInButton`/`UserButton` render their own UI; only our wrapping button uses tokens. Clerk's modal inherits `body` text color automatically.
