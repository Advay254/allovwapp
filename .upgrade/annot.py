import pathlib
def rep(f, old, new):
    p = pathlib.Path(f); s = p.read_text(); assert old in s, (f, old); p.write_text(s.replace(old, new, 1))
rep('server/mcp/mcp-server.ts', "      inputSchema: JSON.parse(", """      // Hints for the client, from the tool name. The REST API still enforces every rule.
      annotations: {
        readOnlyHint: /_(list|get|list_endpoints|list_deliveries|run_history|run_detail|export|node_schema|link_status|capabilities|media_link|validate)$/.test(t.name),
        destructiveHint: /_(revoke|delete|update|update_draft)$/.test(t.name),
      },
      inputSchema: JSON.parse(""")
rep('server/test/mcp-admin.test.ts', "    expect(names).toContain('messages_media_link');\n", """    expect(names).toContain('messages_media_link');
    const listed = (await rpc(manager.secret, 'tools/list', {})).result.tools as unknown as {
      name: string;
      annotations: { readOnlyHint: boolean; destructiveHint: boolean };
    }[];
    const hints = (n: string) => listed.find((t) => t.name === n)?.annotations;
    expect(hints('api_keys_list')).toEqual({ readOnlyHint: true, destructiveHint: false });
    expect(hints('api_keys_revoke')).toEqual({ readOnlyHint: false, destructiveHint: true });
""")
rep('CHANGELOG.md', "backed by `GET /flows/node-schema`.", "backed by `GET /flows/node-schema`.\n- MCP tools now carry read-only and destructive hints.")
