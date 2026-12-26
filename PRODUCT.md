# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Primary: cloud, DevOps and SRE engineers who are comfortable with containers and new to routing, and who want real depth rather than a certification course.
Also served (docs/marketing-strategy.md): working network engineers refreshing BGP, cert students who want hands-on practice, and homelab or self-taught networkers.

## Product Purpose
NetworkNinjas teaches networking through short lessons and labs the learner runs locally. Success for a new visitor is running a first lab.

## Positioning
Each lab boots genuine FRRouting routers on the learner's own machine with one Containerlab command. The learner uses the same vtysh CLI that production FRR uses, not a simulator, video or quiz.

## Operating Context
Learners work between the browser and a terminal. Labs need Docker and Containerlab, on Linux or in a Linux VM on macOS and Windows. Each lab is a zip with a topology file and router configs. Learners check their own work against listed objectives.

## Capabilities and Constraints
- Free. No account required. GitHub sign-in is optional.
- BGP Fundamentals: all 32 units published (18 lessons, 14 labs). SNMP Fundamentals is partly published. Production BGP and OSPF are planned.
- Labs run locally. There is no hosted lab and no auto-grader.
- Content lives in `content/`; counts must be read from it, never hard-coded.

## Brand Commitments
- Name: NetworkNinjas. Existing logo, colours and typefaces stay (confirmed December 2026).
- Headline line in use: "Stop reading about networks. Run them."

## Evidence on Hand
- Lab topologies, configs, solutions and objectives in `content/units/`; topology diagram components in `web/src/components/diagrams/`.
- No testimonials, customer logos, user counts or benchmarks exist. Do not invent them.

## Product Principles
1. Show the real thing: terminal output on the site must be accurate to FRR.
2. State prerequisites before asking someone to run something.
3. Describe finished content as finished and planned content as planned.
