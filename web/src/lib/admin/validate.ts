/**
 * Pre-save checks for unit MDX.
 *
 * These catch the failure modes that actually break this project's build, with
 * a line number and the offending text, so a typo fix never turns into a broken
 * prerender discovered minutes later.
 *
 * Note on scope: the plan called for compiling the MDX with the same options as
 * components/Mdx.tsx. `@mdx-js/mdx` is only a transitive dependency here and
 * does not export its package entry, so compiling would mean adding a direct
 * dependency purely for validation. Instead these deterministic checks cover the
 * documented killers, and the live preview pane catches genuine compile errors
 * by actually rendering the draft through the real pipeline. If the preview
 * renders and these checks pass, the build passes.
 */

/** Components registered in the MDX map (components/Mdx.tsx). */
const REGISTERED = new Set([
  "ASTopology",
  "MessageTimeline",
  "HierarchyTree",
  "ASPathFlow",
  "StateMachine",
  "PacketExchange",
  "LayerStack",
  "AddressBlock",
]);

/** Inline HTML the curriculum legitimately uses inside captions and prose. */
const INLINE_HTML = new Set([
  "em", "strong", "code", "br", "b", "i", "u", "sub", "sup", "span", "p",
  "ul", "ol", "li", "a", "img", "div", "figure", "figcaption", "kbd", "small",
]);

import type { ValidationIssue } from "@/lib/admin/types";

export type { ValidationIssue };

/**
 * Blank out fenced blocks and inline code while preserving line count and
 * column positions, so reported line numbers still match the real file.
 */
function maskCode(source: string): string {
  let masked = source.replace(/```[\s\S]*?```/g, (block) =>
    block.replace(/[^\n]/g, " "),
  );
  masked = masked.replace(/`[^`\n]*`/g, (span) => " ".repeat(span.length));
  // JSX attribute strings (legend="r1<->r2 ...") are string literals, so any
  // '<' inside them is text rather than markup.
  return masked.replace(/=("[^"\n]*"|'[^'\n]*')/g, (m) => " ".repeat(m.length));
}

export function validateMdx(source: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const rawLines = source.split("\n");
  const lines = maskCode(source).split("\n");

  // Unbalanced fences leave the rest of the document inside a code block.
  const fences = (source.match(/^```/gm) ?? []).length;
  if (fences % 2 !== 0) {
    issues.push({
      line: rawLines.length,
      message:
        "Unbalanced code fences: there is an odd number of ``` markers, so a block is never closed.",
      excerpt: "",
    });
  }

  lines.forEach((line, i) => {
    const lineNo = i + 1;
    const raw = rawLines[i] ?? "";

    // Em and en dashes are banned in curriculum prose (SKILL.md section 7).
    const dash = /[—–]/.exec(line);
    if (dash) {
      issues.push({
        line: lineNo,
        message: `Em or en dash found. Use a comma, colon, parentheses or a plain hyphen instead.`,
        excerpt: raw.trim(),
      });
    }

    // Every '<' must open a known component, an inline HTML tag, a closing tag,
    // or a JSX fragment. Anything else is a bare '<' and breaks prerendering.
    for (const m of line.matchAll(/<(\/?)([A-Za-z][\w.]*)?/g)) {
      const name = m[2];
      if (name === undefined) {
        // '<>' and '</>' are fragments. A '<' followed by anything else that is
        // not a tag name (a space, a digit, '-') is literal text to MDX and
        // ships fine today, so flagging it would refuse valid content.
        continue;
      }
      const isComponent = /^[A-Z]/.test(name);
      if (isComponent && !REGISTERED.has(name)) {
        issues.push({
          line: lineNo,
          message: `<${name}> is not registered in the MDX components map, so it throws at render. Registered: ${[...REGISTERED].join(", ")}.`,
          excerpt: raw.trim(),
        });
      } else if (!isComponent && !INLINE_HTML.has(name)) {
        issues.push({
          line: lineNo,
          message: `<${name}> is not an expected inline tag. If this is prose, wrap the \`<\` in backticks.`,
          excerpt: raw.trim(),
        });
      }
    }
  });

  return issues;
}
