import assert from "node:assert/strict";
import { test } from "node:test";
import { addressLines, managementOf, parseFacts } from "./facts.ts";

const output = String.raw`1: lo    inet 127.0.0.1/8 scope host lo\       valid_lft forever preferred_lft forever
1: lo    inet 1.1.1.1/32 scope global lo\       valid_lft forever preferred_lft forever
1: lo    inet6 ::1/128 scope host proto kernel_lo \       valid_lft forever preferred_lft forever
3: eth10    inet 10.0.10.1/24 scope global eth10\       valid_lft forever preferred_lft forever
2: eth2@if9    inet 10.0.2.1/24 brd 10.0.2.255 scope global eth2\       valid_lft forever preferred_lft forever
2: eth2@if9    inet6 2001:db8::1/64 scope global \       valid_lft forever preferred_lft forever
2: eth2@if9    inet6 fe80::1/64 scope link proto kernel_ll \       valid_lft forever preferred_lft forever
76: eth0    inet 172.20.20.9/24 brd 172.20.20.255 scope global eth0\       valid_lft forever preferred_lft forever
router bgp 65009 vrf blue
router bgp 65001
`;

test("addresses and AS number of a node", () => {
  assert.deepEqual(parseFacts(output), {
    asn: "65001",
    addresses: [
      { interface: "lo", address: "1.1.1.1/32" },
      { interface: "eth2", address: "10.0.2.1/24" },
      { interface: "eth2", address: "2001:db8::1/64" },
      { interface: "eth10", address: "10.0.10.1/24" },
    ],
  });
  assert.equal(parseFacts(output, null).addresses[1].address, "172.20.20.9/24");
  assert.deepEqual(parseFacts(""), { addresses: [] });
  assert.deepEqual(parseFacts("sh: ip: not found\n"), { addresses: [] });
});

test("eth0 is management unless a link uses it", () => {
  const ends = (a: string, b: string) => ({ endpoints: [{ node: a, interface: "eth0" }, { node: b, interface: "eth1" }] as [never, never] });
  const lab = { name: "l", nodes: [], links: [ends("r1", "r2")] };
  assert.equal(managementOf(lab, "r1"), null);
  assert.equal(managementOf(lab, "r2"), "eth0");
});

test("a long list is cut", () => {
  const facts = (n: number) => ({ addresses: Array.from({ length: n }, (_, i) => ({ interface: "e", address: `${i}` })) });
  assert.deepEqual(addressLines(facts(4)), ["0", "1", "2", "3"]);
  assert.deepEqual(addressLines(facts(6)), ["0", "1", "2", "+3 more"]);
});
