# Design System Master File — MDG Game Club (UI/UX Pro Max)

> **Source of Truth** generated and verified with the **UI/UX Pro Max** workflow
> (`--variance 2`, `--motion 2`, `--density 2` — Calm, Spacious, Effortless).

---

**Project:** MDG Game Club (Belote, Ludo, Domino, Rami, Poker)
**Target Platforms:** Mobile Web / PWA (320–430px), Tablet (640–1024px), Desktop (1025–1920px+)
**Design Dials:** Variance `2/10` (Minimal & Calm) · Motion `2/10` (Subtle & Fast) · Density `2/10` (Spacious & Uncluttered)

---

## 1. Core UX Principles ("Très facile à utiliser, pas trop compliqué")

1. **Games First (1-Tap Play):** Players see all 5 games immediately after a compact Hero; 1 tap starts matchmaking or opens the game.
2. **One Primary Action per Surface:** Only 1 warm-gold primary CTA per screen/card; secondary actions stay visually quiet (`primary-action` rule).
3. **Decluttered Mobile Header:** Mobile topbar (`< 640px`) keeps only Brand, Balance (`tabular-nums`), Language (`FR/MG`), and Account — hiding secondary telemetry (`NetworkQualityBadge`, Social, Missions).
4. **Progressive Disclosure:** Secondary analytics and account configuration never overpower the primary play journey.
5. **No Emoji as Structural Icons:** Consistent Lucide SVG icons (`stroke-width: 1.75–2`, `aria-hidden="true"` beside visible text).
6. **WCAG AA Accessibility & Ergonomics:** Contrast `>= 4.5:1` for all body text, `>= 44×44px` touch targets, `touch-action: manipulation`, visible keyboard focus rings (`focus-not-obscured`), skip-to-content link, and full `prefers-reduced-motion` support.

---

## 2. Color Palette (Dark Mode — WCAG AA Verified)

| Role | Value | CSS Variable | Contrast vs Bg |
|------|-------|--------------|----------------|
| Background | `#090C11` | `--color-background` | — |
| Surface / Card | `#121722` | `--color-card` | — |
| Surface Elevated | `#192030` | `--color-surface-elevated` | — |
| Primary Accent (Warm Gold) | `#E4C06E` | `--color-primary` | 11.4:1 |
| On Primary | `#141008` | `--color-on-primary` | 10.7:1 vs Primary |
| Live / Success (Emerald) | `#34D399` | `--color-success` | 10.6:1 |
| Destructive | `#F87171` | `--color-destructive` | 7.8:1 |
| Foreground (Primary Text) | `#F6F7F9` | `--color-foreground` | 18.2:1 |
| Secondary Text | `#CBD5E1` | `--color-secondary-foreground` | 12.6:1 |
| Muted Text | `#94A3B8` | `--color-muted-foreground` | 6.8:1 |
| Border Subtle | `rgba(255, 255, 255, 0.09)` | `--color-border` | — |
| Border Strong | `rgba(255, 255, 255, 0.16)` | `--color-border-strong` | — |

---

## 3. Typography (UI/UX Pro Max "Friendly SaaS" Pairing)

- **Heading & UI Font:** `Plus Jakarta Sans` (weights 500, 600, 700, 800) — warm, friendly, effortless readability on every screen size.
- **Monospace / Codes / Numeric:** `JetBrains Mono` + `font-variant-numeric: tabular-nums`.
- **Base Body Size:** `16px` (`1rem`), line-height `1.55`.
- **Headings:** `text-wrap: balance`, crisp negative tracking (`-0.02em`), sequential `h1 → h2 → h3`.

---

## 4. Spacing Rhythm (8px Scale) & Motion

- `--space-1`: `4px` · `--space-2`: `8px` · `--space-3`: `12px` · `--space-4`: `16px` · `--space-5`: `24px` · `--space-6`: `32px` · `--space-8`: `48px`
- **Transitions:** `160ms–200ms cubic-bezier(0.22, 1, 0.36, 1)` on color/border/opacity/shadow only (**no layout-shifting hovers**).
- **Press feedback:** Subtle opacity/brightness response within `100ms`.
- **Reduced Motion:** `@media (prefers-reduced-motion: reduce)` disables all transitions and animations cleanly.
