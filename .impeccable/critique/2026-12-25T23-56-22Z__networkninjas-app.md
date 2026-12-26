---
target: "https://networkninjas.app"
total_score: 27
max_score: 40
na_heuristics: 
p0_count: 0
p1_count: 4
target_identity: "url:https://networkninjas.app/"
timestamp: 2026-12-25T23-56-22Z
slug: networkninjas-app
---
⚠️ DEGRADED: single-context (session rules reserve sub-agents for explicit user requests)

Health 27/40: status 3, real-world match 3, control 3, consistency 2, error prevention 3, recognition 2, efficiency 2, aesthetic 3, error recovery 3, help 3.

Specificity: headline, lab content and diagrams are product-specific; the landing layout is generic dark dev-tool.

Priority issues
- [P1] No site navigation below 640px. SiteHeader.tsx hides Paths, Field Notes and Start training with no menu; footer links neither index. (adapt)
- [P1] Hero terminal is inaccurate. page.tsx TerminalCard shows State "Established"; FRR prints a prefix count in State/PfxRcd, as the bgp-observe-a-session lesson teaches. Right column also touches the frame. (clarify)
- [P1] Commands have no copy button on lab pages. (polish)
- [P1] paper-faint #5d6675 is 3.38:1 on ink and 3.18:1 on raised, used for small text. (audit)
- [P2] Finished content is labelled unfinished: "in-progress", "0 coming", "filling in module by module". (clarify)
- [P2] No resume action on home or path page. (onboard)

Personas: first-timer on a phone cannot reach Paths from a lesson; working engineer spots the terminal error and has to hand-select commands; screen reader user gets unnamed objective checkboxes.

Minor: duplicate H1 on unit pages; hero glow clipped at right edge; 824px prose measure; lab/lesson and time badges hidden on mobile rows; dialogs do not move or trap focus; no skip link; landing mentions a future auto-grader.

Detector: 2 side-tab warnings (Mdx.tsx:114 blockquote, ObjectivesChecklist.tsx:141 hint), both minor. Overlay injection timed out on the live site.

Questions: what if the hero showed real captured lab output? What if home changed for returning learners?
