# DESIGN.md: PTC Website

Look and feel for every page. UI Builders follow it, the UX reviewer
checks against it. Source for brand values: Toastmasters Brand Manual
v2.0 (Rev. 08/2026). Change only with Suresh's approval.

## 1. Visual theme
Warm, confident, welcoming. A neighbourhood club with an international
badge. Generous white space, strong blue, maroon used sparingly for
emphasis, yellow only as a highlight. Real club photos carry the
warmth; decoration stays quiet. It should feel like an invitation,
not a corporate brochure.

## 2. Colour
| Token | Hex | Role |
| --- | --- | --- |
| `loyal-blue` | #004165 | Primary. Header, hero, primary buttons, headings |
| `true-maroon` | #772432 | Primary. Key accents, secondary buttons, milestone marks |
| `cool-gray` | #A9B2B1 | Accent. Borders, dividers, muted backgrounds. Never text |
| `happy-yellow` | #F2DF74 | Accent. Highlights, the main CTA on blue, badges |
| `fair-gray` | #F5F5F5 | Page section background |
| `ink` | #1F2933 | Body text |
| `ink-soft` | #52606D | Secondary text |
| `white` | #FFFFFF | Page background, text on blue or maroon |

- Blue and maroon dominate. Yellow covers small areas only.
- Text contrast is at least 4.5:1. Yellow text never sits on white.
  Gray #A9B2B1 is never used for text.
- Flat colour only. No gradients unless one of the manual's own:
  Blissful Blue #006094 to Loyal Blue, Deep Maroon #3B0104 to Rich
  Maroon #781327, or Fair Gray.

## 3. Typography
- Headings: Montserrat (free alternate for Gotham). H1 700, H2 600,
  H3 600.
- Body: Source Sans 3 (free alternate for Myriad Pro). 400, links
  and labels 600.
- Scale (mobile / desktop): H1 32/48, H2 24/32, H3 20/22, body
  17/18, small 14. Line height 1.2 headings, 1.6 body.
- Guestbook wish notes only: Caveat 600 for the wish and the signer's
  name, in loyal-blue, true-maroon or ink. Nowhere else.
- No word art, text shadows, stretched or outlined type.
- Load with `next/font`, `display: swap`, only the weights used.

## 4. Logo
- Official files in `public/brand/`, unaltered.
- Colour logo on white or fair-gray. White logo on blue or maroon.
- At least 72px wide. Clear space on every side at least the height
  of the wordmark. Nothing overlaps it. Never on a photo that is busy.
- The club name is set as text beside or below the logo, never
  merged into it.

## 5. Components
- Buttons: 48px min height, 8px radius, Montserrat 600.
  Primary: loyal-blue with white text (on blue backgrounds:
  happy-yellow with loyal-blue text). Secondary: white with a
  loyal-blue border. WhatsApp: outlined, with the word "WhatsApp",
  not a green brand block.
- Cards: white, 12px radius, 1px cool-gray border, no heavy shadow.
  No cards inside cards.
- Wish notes: white cards tilted up to 2 degrees with a small
  happy-yellow tape strip; the tilt is off under reduced motion.
- Inputs: 48px height, visible label above, 1px ink-soft border,
  error text in true-maroon with an icon, never colour alone.
- Header: logo left, club name, menu button on mobile, sticky.
- Footer: loyal-blue, white logo, links, then the two Toastmasters
  statements in full at 14px.
- Section rhythm: 56px vertical on mobile, 96px on desktop.

## 6. Layout and spacing
- 4px base. Scale 4, 8, 12, 16, 24, 32, 48, 64, 96.
- Content max width 1120px. Side gutter 16px mobile, 24px tablet.
- One column on mobile. Two or three from 768px.

## 7. States
Every interactive element has hover, focus, active, disabled and
loading. Lists have an empty state with a next step. Forms have an
error state that says what to fix. Focus ring: 3px happy-yellow
outline with a 2px loyal-blue inner ring, always visible.

## 8. Motion
Intensity 2 of 10. 150 to 250ms, ease-out. Only opacity and
transform. The countdown ticks; nothing else loops. Everything stops
under `prefers-reduced-motion`. No scroll-jacking, no parallax.

## 9. Responsive
Designed at 375px first. Tap targets 44px or more. No sideways
scroll. Images use `next/image` with fixed aspect ratios so nothing
shifts on load.

## 10. Accessibility
WCAG AA. One H1 per page. Landmarks, skip link, alt text on every
photo, labels on every input, full keyboard use.

## 11. Photos
Real club photos of people speaking, listening and laughing. Avoid
photos that mainly show children, food, landscapes or buildings.
Placeholders are clearly marked and replaced before launch.

## 12. Do and don't
- Do lead with the visit invitation on every page.
- Do write plainly: "Join us this Sunday", not "Unlock your potential".
- Don't use stock gradients, glass effects or emoji as icons.
- Don't invent a club logo, crest, mascot or tagline.
- Don't use em dashes in copy.
