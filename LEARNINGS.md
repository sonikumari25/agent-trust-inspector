# Learnings and known limits

## Decisions
- Checks are plain code, not an LLM: repeatable, testable, free, and a hostile peer cannot talk them out of a finding.
- A peer's text is data. It is shown with `textContent`, and the reviewer agent has no tools.
- No "safe" verdict. Levels: ok / review / avoid / unknown. The report always lists what we cannot know.
- `inspect_site` is declared `irreversible` only to reuse the runtime's confirmation dialog as our consent card.
  The runtime schema subset has no `pattern`, so the address check lives in code.
- A browser cannot tell a CORS block from a site that is down, so that failure is "blocked_or_unreachable".

## Known limits (be honest about these in the video)
- Redirects are refused and reported, not followed with consent.
- `links.json` is not fetched.
- Private-context key names (`sly_data`, `allow*`) are guesses; confirm against the Neuro SAN reference.
- What a peer's site actions do cannot be known from public files.
- The scanner is regex-based. It can miss rewordings and can over-flag.
- Network definitions on a different origin than the manifest give "unknown".

## Verified
- 26 tests pass. In real Chrome: consent, report, decline, CORS failure, assistant boots and shows the approval dialog.
- Repo example sites (guesthouse, harbor tours) score ok with no findings. Repo `check_partner.mjs` accepts our network.

## Not verified
- The chat path with a real model (needs a key; never put keys in the repo).
- Hosting with real CORS headers; demo peers on a separate public origin.

## Next
- Team GitHub repo, hosting, bridge-shared `inspect_site`, NANDA index lookup, demo video (under 2 minutes, you speak).
