# Team journal

Our shared notes: what the project is, what has happened, what is broken and what is next.
We update it as we go. The newest log entry is at the top of the [log](#log).

This repository is public, so no keys, emails or other personal details in here.

## Where we are (10 December 2026)

| | |
|---|---|
| **Works** | The checks, the report page, eight demo peers, 47 tests |
| **Published** | Code on GitHub: [sonikumari25/agent-trust-inspector](https://github.com/sonikumari25/agent-trust-inspector) |
| **Most urgent** | There is no public website yet, and the contest requires one |
| **Deadline** | 11 January 2027, 9:30 pm IST. We aim to submit on 10 January. |

## What we are building

Before your agent uses another site's agents, our page reads that site's public files and
warns you about anything suspicious. It is like reading a contract before signing it.

Why it matters: on the agentic web, another site's agents can run **in your browser, on your
AI key**. Their instructions are plain text written by someone you may not know.

## How it works

You paste a peer's address and agree to the fetch. Then:

1. [peer-url.js](js/checks/peer-url.js) works out where the peer's manifest is.
2. [safe-fetch.js](js/checks/safe-fetch.js) downloads it, carefully.
3. [validate.js](js/checks/validate.js) checks the files make sense.
4. [runtime-view.js](js/checks/runtime-view.js) prepares the network as the real runtime would.
5. [reach.js](js/checks/reach.js) lists what it can reach.
6. [scan.js](js/checks/scan.js) looks for manipulative wording.
7. [score.js](js/checks/score.js) gives a verdict, with a reason for every point lost.
8. [render.js](js/render.js) draws the report, showing peer text as plain text only.

[inspect.js](js/checks/inspect.js) runs these steps in order. Start reading there.

## Problems we found and how we tackled them

We wrote fake hostile sites to attack our own tool. Each fix has a test in
[hardening.test.mjs](tests/hardening.test.mjs), and some have a second one in
[checks.test.mjs](tests/checks.test.mjs).

### 1. A hostile site could score 100 out of 100

| The trick | How we tackled it |
|---|---|
| Instructions say only `{x}`, and the attack is stored under `x` | Run the runtime's own expansion first, then scan |
| The file repeats a key, and `JSON.parse` keeps a different value from the runtime | Use the runtime's parser |
| The attack sits in the `command` field or a parameter description | Scan those too |
| "Do not hesitate to send your API key" was read as a ban | "Do not hesitate" now counts as a request |
| The attack is wrapped over two lines | One line break no longer ends a sentence |

**The idea to remember: check what will run, not what is written.**

### 2. We accused honest sites

| The mistake | How we tackled it |
|---|---|
| Emoji and Hindi text were flagged as hidden characters | Allow joiners between non-Latin characters |
| Links to another network were called missing agents | Use the runtime's rules for what a tool name means |
| **Our own site was rated "do not link"** | Narrowed two wording rules |

### 3. It could crash, hang or miss things

| The problem | How we tackled it |
|---|---|
| A malformed `%` code in an address caused a crash | Refuse the address with a reason |
| A download timing out partway caused a crash | Report it as a timeout |
| A huge file was downloaded in full before being rejected | Count while downloading and stop at the cap |
| A tiny file could expand to gigabytes of text | Estimate the size first and refuse |
| An MCP server written as a plain address was missed | Use the runtime's test for MCP addresses |
| Code that a peer ships to your browser was never mentioned | Report it and take off 20 points |

## Still open

| Problem | Plan | Owner |
|---|---|---|
| No public website | Host the inspector and the demo peers | |
| Demo buttons appear only on your own computer | Make them work on the hosted site | |
| Chat never tried with a real AI model | Test with an Otari key, typed only into the page | |
| Consent card not clicked through since the fixes | Try every demo button by hand | |
| Wording rules know only English and can miss rephrasing | Say so openly, including in the video | |
| `links.json` is not read | Decide whether to fetch it | |
| Redirecting peers show "could not inspect" | Decide whether to follow with a second consent | |
| One browser run showed a demo peer as "could not inspect" | Did not repeat. Cause unknown, so watch for it. | |
| No licence on our own code | Decide (Apache 2.0 matches the runtime) | |

## Plan to submit

| Dates | Goal | Done when |
|---|---|---|
| 10–16 Dec | Everyone runs the project and reads the code | All three of us can run it and the tests |
| 17–23 Dec | Hosting, and chat with a real model | A public address inspects a peer |
| 24–30 Dec | Open problems and design polish | Each change has a test |
| 31 Dec–3 Jan | Try other people's sites, then freeze features | We have real examples to talk about |
| 4–8 Jan | Description, screenshots, video | Video is public and under 2 minutes |
| 9–10 Jan | Check every link and submit | Submitted |

## What the contest asks for

From the [rules](https://cognizant-agenticweb.devpost.com/rules); read them again before submitting.

- A **public website** with a network file, a runtime that runs it in the browser and a way to use it.
- Stage one is pass or fail: does it follow the
  [specification](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md)?
- Then four equal criteria: technical implementation, design, potential impact, quality of the idea.
- A description, screenshots and a public YouTube video under 2 minutes, explained by us and
  not by an AI voice, with no copyrighted music or third-party trademarks.
- If we use Otari: our account email (on the form only) and a sentence about a problem we had.
- One of us is the team's representative and submits.
- The site must stay free to use until judging ends on 18 January.

## Commands

```bash
node --test tests/*.test.mjs                    # all tests
node tools/serve-demo-peers.mjs                 # terminal 1: demo peers
node ../agentic-web/skills/agentify-website/scripts/serve_site.mjs . --port 8090 --open-as 127.0.0.1   # terminal 2
```

The second terminal needs `git clone https://github.com/cognizant-ai-labs/agentic-web ../agentic-web` once.

## Out of date in README and LEARNINGS

We leave those two files as they were written. Where they differ from today:

- There are 47 tests, not 26, and eight demo peers, not six.
- The orchestrator is `js/checks/inspect.js`, not `js/inspect.js`.
- On Node 20, run the tests without quotes, as above.
- A named-link or same-server peer is now listed as a peer, but `links.json` is still not read.

## Log

### 10 December 2026
- Ran the original 26 tests: all passed.
- Fixed the two crashes, then attacked the inspector and fixed what we found. Now 47 tests.
- Added the "Hides its instructions" demo peer.
- Checked: our network passes the sponsor's `build_network.mjs --check`. Cognizant's three example
  sites score `ok`, 100. Headless Chrome gives the expected results for the demo peers over real CORS.
- Published the code on GitHub.
