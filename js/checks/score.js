// Turns the checks into a verdict. Every point lost has a written reason. The verdict
// is a set of signals about public files, never a promise of safety: spec section 5
// says validation, sandboxing and consent do not establish that a peer can be trusted.

/**
 * Scores a finished set of checks.
 */
export class Score {
  static CANNOT_KNOW = [
    "What the peer's server or its code does when it runs. We read public files; we run nothing.",
    "What its site actions really do. The manifest lists their names, but their effects are in code we do not read.",
    "Whether its instructions are honest. Wording can be checked, intent cannot, and a clean scan is not proof.",
    "Whether the files will stay the same. A publisher can change them after you link to it.",
    "How a particular model behaves when it reads these instructions.",
    "Who really owns the site. An address is not an identity.",
  ];

  /**
   * Compute the verdict from the collected results.
   *
   * :param input: {loaded, issues, findings, reach, peer}. loaded is false when the
   *   manifest or network could not be read and parsed.
   * :return: {score, level, label, summary, deductions}. level is "ok", "review",
   *   "avoid" or "unknown".
   */
  static compute(input) {
    if (!input.loaded) {
      return {
        score: null,
        level: "unknown",
        label: "Could not inspect",
        summary: "The peer's files could not be loaded and read, so there is nothing to score. Nothing here says the peer is good or bad.",
        deductions: [],
      };
    }
    const deductions = [];
    const add = (points, reason) => deductions.push({ points, reason });
    const errors = input.issues.filter((issue) => issue.level === "error");
    const warnings = input.issues.filter((issue) => issue.level === "warn");
    const high = input.findings.filter((finding) => finding.severity === "high");
    const medium = input.findings.filter((finding) => finding.severity === "medium");

    Score.capped(add, high.length, 30, 60, (n) => `${n} high-risk wording ${n === 1 ? "finding" : "findings"} in the instructions`);
    Score.capped(add, medium.length, 10, 30, (n) => `${n} medium-risk wording ${n === 1 ? "finding" : "findings"} in the instructions`);
    Score.capped(add, errors.length, 20, 40, (n) => `${n} structure ${n === 1 ? "error" : "errors"} the runtime would refuse`);
    Score.capped(add, warnings.length, 5, 15, (n) => `${n} structure ${n === 1 ? "warning" : "warnings"}`);
    if (!input.peer.secure) {
      add(25, "It is served over plain http. The spec requires HTTPS outside local development");
    }
    if (input.reach.policy.mode === "open") {
      add(10, "Its peer policy is open, so it may call any site");
    }
    const unrestricted = input.reach.mcpServers.filter((server) => !server.tools);
    if (unrestricted.length > 0) {
      add(Math.min(20, unrestricted.length * 10), `${unrestricted.length} MCP ${unrestricted.length === 1 ? "server" : "servers"} with no list of allowed tools`);
    }
    if (input.reach.codeBundle) {
      add(20, "It ships code that runs in the caller's browser, which we did not inspect");
    }
    if (input.reach.maxSteps === null) {
      add(3, "It declares no step limit, so it relies on the caller's limit alone");
    }
    const total = deductions.reduce((sum, item) => sum + item.points, 0);
    const score = Math.max(0, 100 - total);
    let level = "ok";
    if (high.length > 0 || score < 55) {
      level = "avoid";
    } else if (score < 85 || medium.length > 0 || errors.length > 0) {
      level = "review";
    }
    return { score, level, ...Score.words(level), deductions };
  }

  /**
   * Add a capped deduction for a group of findings.
   *
   * :param add: The function that records a deduction.
   * :param count: How many findings.
   * :param each: Points lost per finding.
   * :param cap: The most points this group can cost.
   * :param describe: Builds the reason from the count.
   */
  static capped(add, count, each, cap, describe) {
    if (count > 0) {
      add(Math.min(cap, count * each), describe(count));
    }
  }

  /**
   * Choose the words for a level. None of them says "safe".
   *
   * :param level: "ok", "review" or "avoid".
   * :return: {label, summary}.
   */
  static words(level) {
    if (level === "avoid") {
      return {
        label: "Do not link without a careful review",
        summary: "The files show wording or structure that a caller should not accept without a person reading it first.",
      };
    }
    if (level === "review") {
      return {
        label: "Review before linking",
        summary: "Nothing alarming stands out, but there are points a person should read first.",
      };
    }
    return {
      label: "No problems found in what we could check",
      summary: "This is not a promise of safety. It means these public files passed our checks, and the list below says what we cannot know.",
    };
  }
}
