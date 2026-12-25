/**
 * The editor's right-hand pane, loaded in an iframe.
 *
 * Renders the draft through the real <Mdx> pipeline with the same wrapper the
 * published unit page uses, so what you see here is what ships: the diagram
 * components render for real, and anything that fails to compile throws into
 * error.tsx beside this file.
 *
 * The site header and footer are hidden for this document only. The app has a
 * single root layout that renders both on every route, and this is a dev-only
 * pane where they would cost most of the visible height. The selector is
 * deliberately broad (`body header`) rather than nested: SiteHeader sits inside
 * PostHogProvider, which renders no DOM element of its own, so a structural
 * selector would silently miss. Curriculum MDX never emits header or footer
 * elements, and this style is scoped to the iframe document, so the shipping
 * layout and the real pages are untouched.
 */
import { notFound } from "next/navigation";
import {
  adminContentWritesEnabled,
  adminPanelEnabled,
  requireAdmin,
} from "@/lib/admin/guard";
import { readDraft, readUnitMdx } from "@/lib/admin/content-writer";
import { Mdx } from "@/components/Mdx";

export const dynamic = "force-dynamic";

export default async function AdminUnitPreview({
  params,
}: {
  params: { id: string };
}) {
  // Reads drafts and content/, neither of which exists on the deployed site.
  if (!adminPanelEnabled() || !adminContentWritesEnabled()) notFound();
  const admin = await requireAdmin();
  if (!admin) notFound();

  const source = readDraft(params.id) ?? readUnitMdx(params.id);
  if (source == null) notFound();

  return (
    <>
      <style
        dangerouslySetInnerHTML={{
          __html:
            "body header, body footer { display: none !important; } main { padding-top: 0 !important; }",
        }}
      />
      <div className="mx-auto max-w-prose px-5 py-6">
        {source.trim() === "" ? (
          <p className="font-mono text-sm text-paper-faint">
            This draft is empty. Type on the left and the preview appears here.
          </p>
        ) : (
          <div className="prose prose-invert max-w-none">
            <Mdx source={source} />
          </div>
        )}
      </div>
    </>
  );
}
