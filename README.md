# Agent Trust Inspector

A static website that reads another agent site's public files (`agent-manifest.json` and its
network file) in the visitor's browser, asks the visitor first, and reports:

- what the peer can reach (other peers, MCP servers, site actions, private-context keys),
- whether the files are valid and the limits it declares,
- wording in its agents' instructions that tries to hijack the caller (with the exact sentence quoted),
- and always, **what we cannot know**.

It never says "safe". The verdict is a set of signals. The checks use no LLM. An optional
assistant (the Open Agentic Web runtime) can run the same inspection and explain the report.

Built for the Open Agentic Web Challenge on Devpost.

## Run it (needs Node 22+)

```bash
# 1. the demo peers (six small fake agent sites, on port 9100)
node tools/build-demo-peers.mjs
node tools/serve-demo-peers.mjs

# 2. the inspector itself (SKILL_DIR = skills/agentify-website in cognizant-ai-labs/agentic-web)
node SKILL_DIR/scripts/serve_site.mjs . --port 8090 --open-as 127.0.0.1
# open http://127.0.0.1:8090/ and click a demo-peer button

# 3. tests
node --test "tests/*.test.mjs"
```

## Rebuild after editing the network

`agent_trust_inspector.hocon` and `agent-manifest.json` are the sources. Never hand-edit
`*.network.json`, `agent-mcp.json`, `.well-known/` or `bridge/` (generated), or `runtime/` (copied unchanged).

```bash
node SKILL_DIR/scripts/build_network.mjs agent_trust_inspector.hocon --manifest agent-manifest.json
node SKILL_DIR/scripts/build_network.mjs agent_trust_inspector.hocon --manifest agent-manifest.json --check
```

## Where things are (read in this order to learn it)

| File | What it teaches |
|---|---|
| `js/checks/peer-url.js` | How a peer address maps to its manifest URL (spec rules) |
| `js/checks/safe-fetch.js` | Fetching untrusted files safely: GET only, no cookies, no redirects, timeout, size cap |
| `js/checks/validate.js` | Checking a manifest and network: names, references, cycles, unreachable agents |
| `js/checks/reach.js` | What a peer can reach |
| `js/checks/scan.js` | Rule-based wording scan, with negation handling |
| `js/checks/score.js` | Turning signals into a level, with a reason for every deduction |
| `js/inspect.js` | The orchestrator: runs the steps in order and stops cleanly |
| `js/render.js` | Drawing the report with `textContent` only (peer text is never HTML) |
| `script.js`, `site-actions.js`, `site.js` | The page, the two actions the assistant gets, the consent card |
| `tools/` | Demo peers builder and server |
| `tests/` | 26 tests: units plus runs against the demo peers |

## Not done yet

See `LEARNINGS.md`.
