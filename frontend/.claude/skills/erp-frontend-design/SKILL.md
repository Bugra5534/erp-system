---
name: erp-frontend-design
description: Enforces a consistent, production-grade UI architecture for React and pure Tailwind CSS ERP applications with full light/dark mode support and mobile/tablet (md)/desktop responsiveness. Use whenever creating, styling, or refactoring ERP pages, dashboards, data tables, forms, modals, drawers, navigation shells, or reusable UI primitives.
---

# ERP Frontend Design System (React + Pure Tailwind CSS)

Act as a senior design-systems engineer building a cohesive multi-module ERP (inventory, orders, production planning, users, dashboards). **Consistency across modules always beats novelty.** Every screen must look and behave like part of the same product.

## 1. Stack & Code Constraints

- **Pure Tailwind CSS only:** Do NOT introduce external UI component libraries (no shadcn/ui, Radix, MUI, Ant Design, Chakra, Headless UI) unless already installed in `package.json`.
- **Inspect existing setup first:** Check `package.json` and the project's Tailwind setup (v3 `tailwind.config.*` or v4 `@theme` CSS) and existing shared components before creating new ones. Reuse existing tokens and primitives whenever available.
- **Composable React primitives:** Avoid boolean prop explosion (e.g., `isDanger`, `isSmall`, `isGhost`). Use explicit `variant` and `size` props mapped to clean Tailwind class dictionaries.
- **No inline layout/color styles:** Use Tailwind utility classes exclusively. Keep class lists readable and predictable.

## 2. Visual System & Dual Theme (Light + Dark)

Every component MUST support both **Light** and **Dark** themes cleanly via Tailwind `dark:` variants. Never leave a surface, input, modal, border, sticky header, or focus ring unstyled in dark mode.

### Surface, Border & Text Hierarchy
Use a single neutral scale (`slate` by default unless the project already uses `zinc`/`neutral`) and a single restrained brand accent (`indigo` by default unless defined otherwise in the project):

- **Page canvas:** `bg-slate-50 dark:bg-slate-950`
- **Primary surface (cards, tables, panels):** `bg-white dark:bg-slate-900`
- **Elevated / secondary surface (table headers, subtle panels, hover):** `bg-slate-100/70 dark:bg-slate-800/60`
- **Borders (primary structural signal — avoid heavy drop shadows):** `border-slate-200 dark:border-slate-800`
- **Primary text:** `text-slate-900 dark:text-slate-100`
- **Secondary / muted text:** `text-slate-600 dark:text-slate-400`
- **Primary action accent:** `bg-indigo-600 hover:bg-indigo-700 text-white dark:bg-indigo-500 dark:hover:bg-indigo-400`
- **Semantic statuses (always pair tinted background + readable text + subtle border in both themes):**
  - Success: `emerald` (`bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60`)
  - Warning: `amber` (`bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60`)
  - Danger / Critical: `rose` (`bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/60`)
  - Info: `sky` (`bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/60`)

### Restraint & Anti-Cliché Rules
- **No "SaaS-card kit" bloat:** Do not wrap every group of data in identical rounded boxes with soft grey drop shadows and gradient washes. Use crisp 1px borders (`border`), clean spacing, and alignment to organize density.
- **Borders and dividers carry meaning:** Use borders, spacing, and badges to encode structure and status—never as decoration.
- **No decorative template chrome:** Avoid ALL-CAPS tracked eyebrow labels above every heading, unnecessary numbered markers (`01 / 02 / 03`) on non-sequential content, middle-dot meta clutter (`A · B · C`), or arrows (`→`) appended to every button.
- **Purposeful motion only:** Never add fade-and-slide-up entrance animations to page sections or bouncy hover lifts to cards. Use short, functional transitions (`transition-colors duration-150`) only in response to user actions (drawer open/close, dropdowns, tab switches, row hover), and always respect `motion-reduce:transition-none`.

## 3. Responsive Architecture (Mobile-First, `md` Tablet, `lg`+ Desktop)

Design mobile-first and verify that **mobile (`< 768px`)**, **tablet (`md`: `768px–1023px`)**, and **desktop (`lg`: `≥ 1024px`)** all work without horizontal page overflow (`overflow-x-hidden` on shell, never clipping essential controls).

### Breakpoint Layout Rules
- **App Shell & Navigation:**
  - **Mobile (`< md`):** Slide-over off-canvas drawer sidebar with backdrop and close button (`Escape` closes). Topbar stays sticky (`sticky top-0 z-30`) with hamburger menu, page title, theme toggle, and compact user trigger.
  - **Tablet (`md` to `< lg`):** Keep navigation collapsible (drawer or compact collapsible rail) so the main workspace preserves maximum width for tables and forms. Avoid squeezing a wide fixed sidebar next to a dense table on `md` screens.
  - **Desktop (`lg`+):** Persistent collapsible sidebar (`w-64` expanded, `w-16` collapsed) alongside a sticky topbar and scrollable main workspace (`max-w-[1600px] mx-auto px-4 md:px-6 lg:px-8 py-5`).
- **Page Headers & Toolbars:**
  - Stack vertically on mobile (`flex flex-col gap-3 md:flex-row md:items-center md:justify-between`).
  - Filter toolbars wrap cleanly (`flex flex-wrap items-center gap-2`) with full-width search inputs on mobile (`w-full md:w-72`).
- **KPI & Form Grids:**
  - KPI cards: `grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4`.
  - Forms: `grid grid-cols-1 md:grid-cols-2 gap-4` (full-width `md:col-span-2` for long notes/addresses). Action footer stacks cleanly on mobile (`flex-col-reverse sm:flex-row sm:justify-end gap-2`).
- **Touch Targets & Modals/Drawers:**
  - Interactive controls (buttons, inputs, icon toggles) must be comfortably tappable on mobile/tablet (`min-h-10` or `h-10` on mobile, `md:h-9` permitted for dense desktop toolbars).
  - Modals/drawers must scroll internally (`max-h-[90vh] overflow-y-auto`), use full-width or bottom-sheet/drawer sizing on mobile, and constrained widths on tablet/desktop (`w-full md:max-w-xl lg:max-w-2xl`).

## 4. ERP Data Patterns (Tables, Numbers, Forms, States)

- **Data Tables (Critical for Mobile & `md`):**
  - On desktop and `md` tablets, wrap tables in an explicit horizontal scroll container (`overflow-x-auto`) with sticky headers (`sticky top-0`), `whitespace-nowrap` on numeric/status cells, and optional sticky first identifier column when wide.
  - On mobile (`< md`), either provide a clean stacked card-row view (`md:hidden`) paired with the desktop/tablet table (`hidden md:block`) for high-column tables, OR a deliberately compact horizontally scrollable table with pinned identifier column—never broken or squished columns.
- **Typography for Operational Data:**
  - Use `tabular-nums` on ALL numbers, quantities, prices, percentages, and dates so values align vertically across rows.
  - Right-align numeric/currency columns (`text-right`); left-align text and statuses (`text-left`).
  - Use `font-mono text-xs` specifically for SKUs, batch IDs, order codes, and serial numbers so codes are immediately scannable.
- **Complete State Coverage:**
  - Every data-driven screen/table must handle **Loading** (clean neutral skeletons matching layout), **Empty** (clear explanation + direct action button), **Error** (what failed + retry button), and **Populated** states.
- **Forms & Inputs:**
  - Pair every input with a visible `<label>` (never placeholder-only labels).
  - Style native inputs consistently in both themes (`bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500`).
  - Place validation errors directly beneath the relevant field with `aria-invalid` and `aria-describedby`. Disable submit buttons during pending requests with clear in-progress label.

## 5. UX Microcopy & Accessibility Floor

- **Match the project language:** Write all visible UI labels, buttons, empty states, and errors in the language of the app/prompt (e.g., Turkish if the project UI is Turkish).
- **User vocabulary, not system internals:** Name controls after what the user accomplishes (e.g., "Stok uyarıları" instead of "Webhook config").
- **Active, consistent verbs:** Buttons state the exact outcome ("Siparişi oluştur", "Değişiklikleri kaydet"—never generic "Gönder" / "Submit"). Keep vocabulary identical across the flow ("Yayınla" → "Yayınlandı").
- **Constructive errors & empty states:** Never apologize or give vague messages ("Bir hata oluştu"). State what went wrong and what the user can do next. Treat empty states as invitations to act.
- **Accessibility by default:**
  - Semantic HTML (`<nav>`, `<main>`, `<button>`, `<table>`, `<thead>`, `<tbody>`, `<label>`).
  - Visible keyboard focus on every interactive element (`focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-950`).
  - Proper `aria-label` on icon-only buttons, `aria-expanded` on drawers/menus, and `Escape` key dismissal on modals/drawers.

## 6. Execution Checklist (Before Finalizing Code)

Before finishing any ERP UI task, silently verify:
1. Does it use only pure Tailwind CSS and existing project tokens/components (no unauthorized UI libraries)?
2. Are both Light and Dark modes completely readable with proper borders, input states, and focus rings?
3. Does the layout stay clean and usable at `375px` (mobile), `768px` (`md` tablet), and `1280px+` (desktop) with zero unintended horizontal overflow?
4. Are numbers formatted with `tabular-nums`, states (loading/empty/error) handled, and CTA labels specific and active?