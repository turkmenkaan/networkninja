/**
 * Works out what a "copy" button on a fenced block should put on the clipboard:
 * the commands a learner types, never prompts, output or annotations.
 */

const SHELL_LANGS = new Set(["bash", "sh", "shell", "zsh"]);

/** `r1# …`, `r1(config-router)# …` */
const ROUTER_LINE = /^\s*([a-z][\w-]*)(?:\([\w-]+\))?#\s+(\S.*)$/;
/** `$ …` */
const SHELL_LINE = /^\s*\$\s+(\S.*)$/;
/** A trailing note to the reader, e.g. `show ip bgp   ← look for *>` */
const ANNOTATION = /\s+←.*$/;

/**
 * Returns the copyable commands, or null when the block should have no button:
 * it is only output, or it types into more than one router, so no single paste
 * would be right.
 */
export function copyableCommands(
  text: string,
  lang: string | undefined,
): string | null {
  const lines = text.replace(/\s+$/, "").split("\n");

  if (lang && SHELL_LANGS.has(lang)) {
    // Shell blocks are commands throughout. Drop any router prompt lines: they
    // belong to the vtysh session the command above them opens.
    const shell = lines
      .filter((l) => !ROUTER_LINE.test(l))
      .map((l) => l.replace(SHELL_LINE, "$1"));
    return shell.join("\n").trim() || null;
  }

  const hosts = new Set<string>();
  const commands: string[] = [];
  for (const line of lines) {
    const router = ROUTER_LINE.exec(line);
    const shell = router ? null : SHELL_LINE.exec(line);
    if (!router && !shell) continue;
    hosts.add(router ? router[1] : "$");
    commands.push((router ? router[2] : shell![1]).replace(ANNOTATION, ""));
  }
  return hosts.size === 1 ? commands.join("\n") : null;
}
