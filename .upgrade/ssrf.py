import pathlib
def rep(f, old, new):
    p = pathlib.Path(f); s = p.read_text(); assert old in s, (f, old); p.write_text(s.replace(old, new, 1))
rep('server/lib/net-guard.ts', "  const v4 = ipv4Parts(address.replace(/^::ffff:/i, ''));\n  if (v4) {", """  // An IPv4 mapped address may be written in hex (::ffff:a9fe:a9fe), so read its numbers.
  const g = isIP(address) === 6 ? parseIPv6(address) : null;
  const mapped = g && g.slice(0, 5).every((n) => n === 0) && g[5] === 0xffff;
  const [hi = 0, lo = 0] = mapped ? g.slice(6) : [];
  const v4 = ipv4Parts(mapped ? `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}` : address);
  if (v4) {""")
rep('server/test/ssrf.test.ts', """      await expect(guardedRequest(url, { ...base, allowPrivate: true })).rejects.toBeInstanceOf(
        GuardError,
      );""", """      // "blocked", not just any failure: an address that does not answer would hide a hole.
      await expect(guardedRequest(url, { ...base, allowPrivate: true })).rejects.toMatchObject({
        code: 'blocked',
      });""")
rep('CHANGELOG.md', "- A key can only grant scopes it holds", "- Fixed: with private networks allowed, `::ffff:169.254.169.254` could reach the cloud metadata service.\n- A key can only grant scopes it holds")
