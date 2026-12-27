# Page-Specific Override — Dashboard

> **LOGIC:** This file overrides `MASTER.md` for the Dashboard page only.  
> Check this file first when building or modifying the dashboard.  
> Otherwise, fall back to `MASTER.md`.

---

**Page:** Dashboard (`/dashboard`)
**Generated:** 2026-12-27
**Stack:** Next.js 16 App Router, React 19, Tailwind CSS
**Product Type:** SaaS / CRM Dashboard (Artist Management)

---

## Page Pattern (overrides MASTER)

**Pattern:** App Shell (Sidebar + Filterable Data Table + Detail Panel)
**Section Order:**
1. Sidebar / Top Navigation
2. Filter & Search Bar
3. KPI / Status Strip
4. Primary Data Table
5. Detail Panel

**Chart placement:** Charts live inside panels as cards within the data area, not as marketing hero sections.

---

## Dashboard-Specific Rules

### Charts & Data (§10 Charts & Data)

- **Chart type:** Match chart to data. Trend → area/line; comparison → bar; proportion → ring/donut (max 5 categories).
- **No color-only meaning:** Every data series must be distinguishable by pattern, position, or label — not color alone. WCAG: data lines/bars vs background ≥3:1; data text labels ≥4.5:1.
- **Data table fallback:** Every chart must have an accessible HTML table alternative or `aria-label`/`aria-describedby` describing the key insight. Charts alone are not screen-reader friendly.
- **Legend visible:** Always show legend near the chart; never detached below a scroll fold.
- **Tooltip on interact:** Provide tooltips/data labels on hover (web) or tap (mobile) showing exact values.
- **Axis labels:** Label axes with units and readable scale; avoid truncated/rotated labels on mobile.
- **Responsive chart:** Charts must reflow or simplify on small screens (fewer ticks, horizontal layout).
- **Empty data state:** Show "No data yet" + guidance, not a blank chart.
- **Loading chart:** Use skeleton/shimmer placeholder while data loads; don't show an empty axis frame.
- **Animation optional:** Chart entrance animations must respect `prefers-reduced-motion`; data readable immediately.
- **Touch target:** Interactive chart elements (points, segments) ≥44pt tap area or expand on touch.
- **No pie overuse:** Avoid pie/donut for >5 categories; switch to bar chart.

### Density (overrides MASTER density 7/10 → 8/10 for dashboard)

- **Dashboard density:** High (8–10). Use compact spacing scale (8–32px) for data-dense surfaces.
- **Spacing tokens for dashboard:** `--space-xs: 4px`, `--space-sm: 8px`, `--space-md: 12px`, `--space-lg: 16px`.

### Motion (overrides MASTER motion 4/10 → 3/10 for dashboard)

- **Dashboard motion:** Subtle. Data charts should not use heavy `back.out` overshoot (reads as sloppy on informational UI). Use standard fade/scale entrances only.
- **Respect `prefers-reduced-motion`:** Skip non-essential chart animation; render final state immediately.

### Accessibility (§1 Accessibility — CRITICAL)

- Contrast 4.5:1 for normal text; 3:1 for large text/UI components.
- Visible focus rings (2–4px).
- `aria-label` on icon-only buttons; semantic icons.
- Keyboard nav matches visual order.
- `prefers-reduced-motion` respected.

### Anti-Patterns (Do NOT Use on Dashboard)

- ❌ Emojis as icons (use Lucide/Heroicons SVG)
- ❌ Missing `cursor:pointer` on clickables
- ❌ Instant state changes (use 150–300ms transitions)
- ❌ Low contrast text (< 4.5:1)
- ❌ Invisible focus states
- ❌ Charts relying on color alone
- ❌ Charts without accessible table/aria fallback
- ❌ `back.out` overshoot on dense data tables

---

## Component Specs (Dashboard)

### Area Chart (trend over time)

Use for: Messages, tasks, revenue over time (7–30 days).

```tsx
<AreaChart data={data} xDataKey="date" aspectRatio="auto">
  <Grid horizontal />
  <Area dataKey="messages" fill="var(--chart-1)" fillOpacity={0.25} fadeEdges />
  <Area dataKey="tasks" fill="var(--chart-2)" fillOpacity={0.25} fadeEdges />
  <XAxis numTicks={7} />
  <ChartTooltip />
</AreaChart>
```

- Opacity max 0.3 (avoid heavy gradients obscuring data — §10 `trend-emphasis`).
- Grid lines low-contrast (`var(--chart-grid)` / gray-200 equivalent) so they don't compete with data (§10 `gridline-subtle`).
- Provide `aria-label` describing the trend insight.

### Ring Chart (proportion / status breakdown)

Use for: Task status (completed/pending/overdue), max 5 categories.

```tsx
<RingChart data={data} size={240} strokeWidth={14} ringGap={8} ...>
  {data.map((item, index) => <Ring key={item.label} index={index} />)}
  <RingCenter defaultLabel="Tasks" />
</RingChart>
```

- Max 5 rings/categories (§10 `no-pie-overuse`).
- Center shows total + hovered value.
- Legend with clickable series toggle (§10 `legend-interactive`).

---

## Pre-Delivery Checklist (Dashboard)

- [ ] No emojis used as icons (SVG: Lucide/Heroicons)
- [ ] All icons from consistent set (Lucide)
- [ ] `cursor-pointer` on all clickable elements
- [ ] Hover states with smooth transitions (150–300ms)
- [ ] Text contrast 4.5:1 minimum
- [ ] Focus states visible for keyboard nav
- [ ] `prefers-reduced-motion` respected (charts render final state)
- [ ] Responsive: 375px, 768px, 1024px, 1440px
- [ ] No horizontal scroll on mobile
- [ ] Charts have accessible aria-label / table fallback
- [ ] Chart data not conveyed by color alone
- [ ] Legend visible and positioned near chart
