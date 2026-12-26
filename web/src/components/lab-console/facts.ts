/**
 * What the canvas shows under a node: its addresses and AS number, read from
 * the running node. So it is what is configured now, never what a lab expects.
 */
import type { Lab } from "../../../../lab-agent/protocol/protocol";

export interface NodeFacts {
  /** From `router bgp`. */
  asn?: string;
  addresses: { interface: string; address: string }[];
}

/** Read-only, and works with BusyBox and without FRR. */
export const FACTS_COMMAND =
  "ip -o addr show; command -v vtysh >/dev/null && vtysh -c 'show running-config' 2>/dev/null | grep '^router bgp '";

/** `management`: containerlab's own interface, left out unless a link uses it. */
export function parseFacts(output: string, management: string | null = "eth0"): NodeFacts {
  const facts: NodeFacts = { addresses: [] };
  for (const line of output.split("\n")) {
    const bgp = /^router bgp (\S+)( vrf )?/.exec(line);
    // The default instance wins over those of VRFs.
    if (bgp && (!facts.asn || !bgp[2])) facts.asn = bgp[1];
    const found = /^\d+:\s+(\S+)\s+inet6?\s+(\S+)/.exec(line);
    if (!found || /\sscope (host|link)\b/.test(line)) continue;
    const name = found[1].split("@")[0];
    if (name !== management) facts.addresses.push({ interface: name, address: found[2] });
  }
  // The loopback first: it is often the router's ID.
  const rank = (name: string) => (name.startsWith("lo") ? 0 : 1);
  facts.addresses.sort(
    (a, b) =>
      rank(a.interface) - rank(b.interface) || a.interface.localeCompare(b.interface, "en", { numeric: true }),
  );
  return facts;
}

export function managementOf(lab: Lab, node: string): string | null {
  const used = lab.links.some((l) => l.endpoints.some((e) => e.node === node && e.interface === "eth0"));
  return used ? null : "eth0";
}

const MAX_ADDRESSES = 4;

/** The addresses to show, as lines of text. */
export function addressLines({ addresses }: NodeFacts): string[] {
  const all = addresses.map((a) => a.address);
  if (all.length <= MAX_ADDRESSES) return all;
  return [...all.slice(0, MAX_ADDRESSES - 1), `+${all.length - MAX_ADDRESSES + 1} more`];
}
