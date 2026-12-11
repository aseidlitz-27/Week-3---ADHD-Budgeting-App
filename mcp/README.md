# ADHD Budget Coach — internal MCP server (Week 8 stretch)

A small [Model Context Protocol](https://modelcontextprotocol.io) server that exposes
the signed-in user's **own** budget data as MCP tools, so an MCP host (e.g. Claude
Desktop) can read the same grounded figures the in-app Closed-RAG coach uses.

It is **internal by design**: it runs locally with the user's own Supabase
credentials and session token, so Supabase **Row Level Security scopes every read to
that one user**. There is no new public endpoint and no service-role key. The finance
logic mirrors `lib/retrieval/userFinance.ts`; all figures are computed in code from
real rows, never by a model. See `docs/adr/0013-internal-mcp-server-stretch.md`.

## Tools

| Tool | Returns |
|---|---|
| `get_budget_summary` | total balance, safe-to-spend, 30-day income/spend, counts |
| `get_safe_to_spend` | safe-to-spend figure + how it's derived |
| `list_upcoming_bills` | upcoming unpaid bills + total owed |
| `get_spending_by_category` | last-30-day spending grouped by category |
| `get_recent_transactions` | recent transactions (optional `search`, `limit`) |

## Run it

Requires Node 18+ and the repo's dependencies installed (`npm install`).

```bash
export SUPABASE_URL="https://<project-ref>.supabase.co"
export SUPABASE_ANON_KEY="<your anon key>"
export SUPABASE_ACCESS_TOKEN="<your session access token>"   # see below
npm run mcp:serve
```

The server speaks MCP over **stdio** — an MCP host launches it; you won't interact
with it directly in the terminal (it prints `ready on stdio` to stderr).

### Getting `SUPABASE_ACCESS_TOKEN`

This is your own logged-in session token (not a long-lived secret — it expires):

1. Log in to the app in your browser.
2. Open DevTools → Application → Local Storage → the app origin.
3. Find the key `sb-<project-ref>-auth-token` and copy the `access_token` value from
   its JSON.

`SUPABASE_URL` and `SUPABASE_ANON_KEY` are the same values as
`NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` in `.env.local`.

## Connect it to Claude Desktop

Add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "adhd-budget-coach": {
      "command": "node",
      "args": ["/absolute/path/to/week-3-adhd-budgeting-app/mcp/budget-coach-mcp-server.mjs"],
      "env": {
        "SUPABASE_URL": "https://<project-ref>.supabase.co",
        "SUPABASE_ANON_KEY": "<your anon key>",
        "SUPABASE_ACCESS_TOKEN": "<your session access token>"
      }
    }
  }
}
```

Restart Claude Desktop; the five budget tools appear. Because the token is RLS-scoped,
the host can only ever read **your** data.

## Security notes

- **RLS-scoped:** reads run as your user; the server never uses a service-role key.
- **No secrets in the repo:** all credentials come from env / the host config.
- **Token hygiene:** the access token expires; re-copy it when the host can no longer
  read your data. Treat it like a password while it's valid.
