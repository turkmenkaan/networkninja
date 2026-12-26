import Link from "next/link";
import {
  listPathIds,
  loadPath,
  pathStats,
} from "@/lib/content/paths";
import { Logo } from "@/components/Logo";
import { ArrowIcon, BookIcon, FlaskIcon } from "@/components/ui";
import { AvailablePathCard, ComingSoonPathCard } from "@/components/PathCard";
import { NotifySignup } from "@/components/NotifySignup";
import { JsonLd } from "@/components/JsonLd";
import { Faq } from "@/components/Faq";
import { LinkCutBench } from "@/components/landing/LinkCutBench";
import { SITE_URL, SITE_NAME, SITE_ALTERNATE_NAMES } from "@/lib/site";

/** The lab the hero replays and its button opens. */
const FIRST_LAB = "bgp-observe-a-session";

const H2 =
  "text-balance font-display text-3xl font-bold tracking-tight text-paper sm:text-4xl";
const PRIMARY =
  "group inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-blade px-6 py-3 font-semibold text-ink transition-colors hover:bg-[#7debd5]";

const HOME_FAQ = [
  {
    q: "Is NetworkNinjas free?",
    a: "Yes. Every lesson and every lab is free right now. The labs run on your own machine with Containerlab, so there is nothing to pay for and no account required to start.",
  },
  {
    q: "Do I need to install anything?",
    a: "The lessons need only a browser. To run a lab you need Docker and Containerlab, on Linux directly or through Docker Desktop's Linux VM on macOS and Windows. Each lab deploys with a single containerlab command, and the lab-environment-setup lesson walks you through it once.",
  },
  {
    q: "What is Containerlab, and are these real routers?",
    a: "Containerlab is an open-source tool that boots real network-OS containers and wires them together with virtual links. NetworkNinjas labs run genuine FRRouting routers, so you practice on the same vtysh CLI and real BGP that production networks use, not a simplified simulator.",
  },
  {
    q: "Do I need prior networking experience?",
    a: "Comfort with IP addressing and subnets is enough to begin. The BGP path starts from why BGP exists and builds up to configuring eBGP and iBGP, steering path selection, and writing routing policy.",
  },
  {
    q: "Is this videos or multiple-choice quizzes?",
    a: "Neither. You read tight, operator-grade theory, then boot real routers, break things, and verify your work with the same read-only checks a grader would run. The CLI you learn is the CLI production runs.",
  },
];

export default function HomePage() {
  const path = loadPath("bgp-fundamentals");
  const stats = path ? pathStats(path) : null;
  const moduleCount = path?.modules.length ?? 0;

  // Other paths beyond the featured one, driven by the manifest directory so
  // new paths appear here automatically. A path with at least one live unit is
  // shown as available; only paths with nothing live yet are "coming soon".
  const otherPaths = listPathIds()
    .filter((id) => id !== "bgp-fundamentals")
    .map((id) => loadPath(id))
    .filter((p): p is NonNullable<typeof p> => p != null)
    .map((p) => ({ path: p, stats: pathStats(p) }));
  const alsoAvailable = otherPaths
    .filter((e) => e.stats.live > 0)
    .sort((a, b) => b.stats.live - a.stats.live);
  const upcomingPaths = otherPaths.filter((e) => e.stats.live === 0);

  const orgId = `${SITE_URL}/#organization`;
  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": orgId,
        name: SITE_NAME,
        alternateName: SITE_ALTERNATE_NAMES,
        url: SITE_URL,
        logo: `${SITE_URL}/icon.svg`,
        description:
          "Hands-on networking education: learn by running real FRR routers with Containerlab.",
      },
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        url: SITE_URL,
        name: SITE_NAME,
        alternateName: SITE_ALTERNATE_NAMES,
        publisher: { "@id": orgId },
        description:
          "Learn networking the way operators actually work: read the theory, then drop into real FRR labs you run yourself with Containerlab.",
      },
    ],
  };

  return (
    <div className="mx-auto max-w-shell px-5 sm:px-8">
      <JsonLd data={structuredData} />

      {/* ── Hero: the pitch, then the bench that proves it ── */}
      <section className="pt-12 sm:pt-16">
        <div className="grid gap-7 lg:grid-cols-[1.35fr_1fr] lg:items-end lg:gap-14">
          <h1 className="text-balance font-display text-[2.6rem] font-extrabold leading-[1.02] tracking-[-0.03em] text-paper sm:text-6xl lg:text-[4.6rem]">
            Stop reading about networks.{" "}
            <span className="text-blade">Run them.</span>
          </h1>
          <div>
            <p className="max-w-xl text-lg leading-relaxed text-paper-muted">
              If you can run containers, you can run routers. Start two on your
              laptop, break the link between them, and learn BGP, the protocol
              that connects the internet&apos;s networks, from what they do next.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-4">
              <Link href={`/units/${FIRST_LAB}`} className={PRIMARY}>
                Run your first lab
                <ArrowIcon className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </Link>
              <span className="text-sm leading-snug text-paper-muted">
                Free, no account.
                <br />
                Needs Docker and Containerlab.
              </span>
            </div>
          </div>
        </div>

        <div className="mt-10 sm:mt-12">
          <LinkCutBench />
        </div>
      </section>

      {/* ───────────────────── Live stats strip ───────────────────── */}
      {stats && (
        <section className="mt-10 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-ink-line bg-ink-line sm:grid-cols-4">
          <Stat label="Modules" value={moduleCount} />
          <Stat label="Live units" value={stats.live} />
          <Stat label="Hands-on labs" value={stats.labs} accent />
          <Stat label="Minutes of content" value={stats.totalMinutes} />
        </section>
      )}

      {/* ───────────────────── How it works ───────────────────── */}
      <section className="py-20">
        <h2 className={H2}>
          The loop
        </h2>
        <div className="mt-8 grid gap-5 md:grid-cols-3">
          <Step
            n="01"
            icon={<BookIcon className="h-5 w-5" />}
            title="Read the theory"
            body="Tight, operator-grade lessons. No 40-minute videos, just the mental model you need, with the protocol mechanics made concrete."
          />
          <Step
            n="02"
            icon={<FlaskIcon className="h-5 w-5" />}
            title="Boot a real lab"
            body="Download a Containerlab topology and bring up genuine FRR routers on your own machine. The CLI you learn is the CLI production runs."
          />
          <Step
            n="03"
            icon={<ArrowIcon className="h-5 w-5" />}
            title="Verify yourself"
            body="Each lab ships a self-verify checklist of real read-only checks, the same ones a future auto-grader will run. Prove it's Established."
          />
        </div>
      </section>

      {/* ───────────────────── Hero path card ───────────────────── */}
      {path && stats && (
        <section id="paths" className="scroll-mt-20 pb-20">
          <Link
            href={`/paths/${path.id}`}
            className="group block overflow-hidden rounded-2xl border border-ink-line bg-ink-raised shadow-panel transition-colors hover:border-blade/40"
          >
            <div className="grid gap-8 p-7 sm:p-10 lg:grid-cols-[1fr_auto] lg:items-center">
              <div>
                <span className="font-mono text-xs uppercase tracking-[0.18em] text-blade-dim">
                  Featured path
                </span>
                <h3 className="mt-3 font-display text-3xl font-bold sm:text-4xl tracking-tight text-paper">
                  {path.title}
                </h3>
                <p className="mt-3 max-w-2xl leading-relaxed text-paper-muted">
                  {path.summary}
                </p>
                <div className="mt-5 flex flex-wrap gap-2 font-mono text-xs text-paper-muted">
                  <span className="rounded-full border border-ink-line px-2.5 py-1">
                    {stats.live} live units
                    {stats.planned > 0 ? ` · ${stats.planned} coming` : ""}
                  </span>
                  <span className="rounded-full border border-ink-line px-2.5 py-1">
                    {stats.labs} labs
                  </span>
                  <span className="rounded-full border border-ink-line px-2.5 py-1">
                    {path.network_os}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-3 self-start lg:self-center">
                <Logo className="h-16 w-16 text-blade/80 transition-transform duration-700 group-hover:rotate-[135deg]" />
                <ArrowIcon className="h-6 w-6 text-paper-muted transition-all group-hover:translate-x-1 group-hover:text-blade" />
              </div>
            </div>
          </Link>
        </section>
      )}

      {/* ───────────────────── Also available ───────────────────── */}
      {alsoAvailable.length > 0 && (
        <section className="pb-20">
          <h2 className={H2}>
            Also available
          </h2>
          <div
            className={`mt-8 grid gap-5 ${alsoAvailable.length > 1 ? "md:grid-cols-2" : ""}`}
          >
            {alsoAvailable.map(({ path: p, stats: s }) => (
              <AvailablePathCard key={p.id} path={p} stats={s} />
            ))}
          </div>
        </section>
      )}

      {/* ───────────────────── Upcoming paths ───────────────────── */}
      {upcomingPaths.length > 0 && (
        <section className="pb-20">
          <h2 className={H2}>
            More paths landing soon
          </h2>
          <div className="mt-8 grid gap-5 md:grid-cols-2">
            {upcomingPaths.map(({ path: p, stats: s }) => (
              <ComingSoonPathCard key={p.id} path={p} stats={s} />
            ))}
          </div>
        </section>
      )}

      {/* ───────────────────────── FAQ ───────────────────────── */}
      <Faq
        items={HOME_FAQ}
        heading="Frequently asked"
        headingClassName={H2}
        className="pb-20"
      />

      {/* ───────────────────── Notify signup ───────────────────── */}
      <section className="pb-20">
        <div className="overflow-hidden rounded-2xl border border-ink-line bg-ink-raised p-8 shadow-panel sm:p-10">
          <div className="grid gap-8 lg:grid-cols-[1fr_auto] lg:items-center">
            <div>
              <span className="font-mono text-xs uppercase tracking-[0.18em] text-blade-dim">
                Stay in the loop
              </span>
              <h2 className="mt-3 font-display text-2xl font-bold tracking-tight text-paper sm:text-3xl">
                Get pinged when new lessons &amp; labs land
              </h2>
              <p className="mt-3 max-w-xl leading-relaxed text-paper-muted">
                More paths are on the way. Drop your email and we&apos;ll let you
                know when fresh content drops.
              </p>
            </div>
            <NotifySignup source="landing" className="w-full lg:w-[24rem]" />
          </div>
        </div>
      </section>
    </div>
  );
}

function Stat({
  label,
  value,
  accent = false,
}: {
  label: string;
  value: number;
  accent?: boolean;
}) {
  return (
    <div className="bg-ink px-5 py-6 text-center">
      <div
        className={`font-display text-3xl font-bold tracking-tight ${
          accent ? "text-blade" : "text-paper"
        }`}
      >
        {value}
      </div>
      <div className="mt-1 font-mono text-[0.68rem] uppercase tracking-[0.14em] text-paper-muted">
        {label}
      </div>
    </div>
  );
}

function Step({
  n,
  icon,
  title,
  body,
}: {
  n: string;
  icon: React.ReactNode;
  title: string;
  body: string;
}) {
  return (
    <div className="rounded-2xl border border-ink-line bg-ink-raised p-6 transition-colors hover:border-ink-line hover:bg-ink-glow/50">
      <div className="flex items-center justify-between">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-blade/25 bg-blade/10 text-blade">
          {icon}
        </span>
        <span className="font-mono text-sm text-paper-muted">{n}</span>
      </div>
      <h3 className="mt-4 font-display text-xl font-bold text-paper">
        {title}
      </h3>
      <p className="mt-2 leading-relaxed text-paper-muted">{body}</p>
    </div>
  );
}
