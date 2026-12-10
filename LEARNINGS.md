# Learnings

Known limits are listed in [README.md](README.md#known-limits).

## Decisions
- Checks are plain code, not an AI model: repeatable, testable, free, and a hostile peer cannot talk them out of a finding.
- A peer's text is data. It is shown with `textContent`, and the reviewer agent has no tools.
- No "safe" verdict. Levels: ok / review / avoid / unknown. The report always lists what we cannot know.
- Check what the runtime will run, not the raw file. We import the runtime's parser and rules and never edit them.
- Redirects are refused even though the spec's runtime follows them: consent was for one origin.
- `inspect_site` is declared `irreversible` only to reuse the runtime's confirmation dialog as our consent card.
  The runtime schema subset has no `pattern`, so the address check lives in code.

## Lessons
- Passing tests only prove what the tests ask. Our first 26 passed while hostile peers scored 100.
- Two parsers reading one file can disagree. Attackers use that gap.
- A security tool that cries wolf gets ignored, so test it on honest input too, including your own.

## Verified (10 December 2026)
- 47 tests pass on Node 20.20.2.
- Headless Chrome: all eight demo peers over real CORS, and the page boots the assistant up to the key prompt.
  One run in about fifteen reported a demo peer as "could not inspect". It did not repeat; the cause is unconfirmed.
- The agentic-web repository's `build_network.mjs --check` passes for our network.

## Not verified
- The chat with a real model (needs a key; never put keys in the repository).
- The consent card and decline path after the latest changes (not clicked by hand).
- Public hosting, and demo peers on a second public origin.

## Next
- Host the inspector and the demo peers publicly. A public URL is required to enter the contest,
  and the demo buttons currently appear only on a local address.
- Try the inspector on other teams' sites and record false positives.
- Decide whether to fetch `links.json`.
- Demo video (under 2 minutes, narrated by us).
