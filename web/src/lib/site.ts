/**
 * The canonical site origin, used for metadataBase, robots, sitemap, and the
 * absolute URLs in JSON-LD / OpenGraph.
 *
 * The production domain is networkninjas.app. Set NEXT_PUBLIC_SITE_URL in the
 * environment (Vercel) to override per-environment (e.g. a preview URL); if it
 * is unset, everything falls back to the production domain. Wiring it here means
 * the domain is correct everywhere from one place (see PREFLIGHT P0 "Real domain
 * + production URLs").
 */
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://networkninjas.app"
).replace(/\/$/, "");

export const SITE_NAME = "NetworkNinjas";

/**
 * Other ways people write the brand. Search Console showed the two-word
 * "network ninjas" query landing on page two, so the homepage WebSite and
 * Organization structured data declare these as alternateName, which Google's
 * site-name system reads.
 */
export const SITE_ALTERNATE_NAMES = ["Network Ninjas"];

/**
 * Whether lab pages link to the Lab Console on the learner's machine. Off until
 * the image networkninja/lab-agent is published: before that, the command those
 * pages show cannot work. Set NEXT_PUBLIC_LAB_CONSOLE=1 to turn it on.
 */
export const LAB_CONSOLE_ENABLED = process.env.NEXT_PUBLIC_LAB_CONSOLE === "1";
