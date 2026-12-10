// Draws an inspection report into the page. Everything that came from a peer is put in
// with textContent, never as HTML: a peer controls its own text, and a hostile one will
// try markup. Do not change this to innerHTML.

/**
 * Builds the report's DOM from a report object.
 */
export class Render {
  static STATUS_WORDS = { pass: "Pass", warn: "Warning", fail: "Fail", info: "Note" };
  static LEVEL_CLASS = { ok: "level-ok", review: "level-review", avoid: "level-avoid", unknown: "level-unknown" };

  /**
   * Create an element.
   *
   * :param tag: The tag name.
   * :param className: A class name, or "".
   * :param text: Text content, or "".
   * :return: The element.
   */
  static el(tag, className = "", text = "") {
    const node = document.createElement(tag);
    if (className) {
      node.className = className;
    }
    if (text) {
      node.textContent = text;
    }
    return node;
  }

  /**
   * Draw a whole report into a container, replacing what was there.
   *
   * :param container: The element to fill.
   * :param report: The report from Inspector.run.
   */
  static report(container, report) {
    container.replaceChildren(
      Render.verdict(report),
      Render.steps(report),
      Render.findings(report),
      Render.reach(report),
      Render.deductions(report),
      Render.cannotKnow(report),
      Render.files(report),
    );
  }

  /**
   * Draw the verdict banner.
   *
   * :param report: The report.
   * :return: The element.
   */
  static verdict(report) {
    const box = Render.el("div", `verdict ${Render.LEVEL_CLASS[report.verdict.level]}`);
    box.append(Render.el("h2", "", report.verdict.label));
    if (report.verdict.score !== null) {
      box.append(Render.el("p", "score", `Score ${report.verdict.score} out of 100. This counts signals in public files. It is not a promise of safety.`));
    }
    box.append(Render.el("p", "", report.verdict.summary));
    if (report.peer) {
      box.append(Render.el("p", "peer-line", `${report.peer.networkName} on ${report.peer.origin}`));
    }
    return box;
  }

  /**
   * Draw the list of checks, each with a word as well as a colour.
   *
   * :param report: The report.
   * :return: The element.
   */
  static steps(report) {
    const section = Render.el("section", "block");
    section.append(Render.el("h3", "", "What we checked"));
    const list = Render.el("ul", "steps");
    for (const step of report.steps) {
      const item = Render.el("li", `step status-${step.status}`);
      item.append(Render.el("span", "status-word", Render.STATUS_WORDS[step.status] || step.status));
      item.append(Render.el("strong", "", ` ${step.title}. `));
      item.append(Render.el("span", "", step.detail));
      list.append(item);
    }
    section.append(list);
    return section;
  }

  /**
   * Draw the instruction findings with the matched sentence quoted.
   *
   * :param report: The report.
   * :return: The element.
   */
  static findings(report) {
    const section = Render.el("section", "block");
    section.append(Render.el("h3", "", "Wording that needs a person's eyes"));
    if (report.findings.length === 0) {
      section.append(Render.el("p", "", "Nothing matched. That does not prove the instructions are honest."));
      return section;
    }
    // One card per matched sentence: several rules can match the same sentence.
    const groups = new Map();
    for (const finding of report.findings) {
      const key = `${finding.agent}|${finding.excerpt}`;
      if (!groups.has(key)) {
        groups.set(key, []);
      }
      groups.get(key).push(finding);
    }
    const rank = { high: 0, medium: 1, low: 2 };
    for (const group of groups.values()) {
      group.sort((a, b) => rank[a.severity] - rank[b.severity]);
      const top = group[0];
      const card = Render.el("div", `finding severity-${top.severity}`);
      card.append(Render.el("p", "finding-head", `${top.severity === "high" ? "High risk" : top.severity === "medium" ? "Medium risk" : "Low risk"}: ${[...new Set(group.map((item) => item.category))].join("; ")}`));
      card.append(Render.el("blockquote", "", top.excerpt));
      for (const item of group) {
        card.append(Render.el("p", "finding-why", item.why));
      }
      card.append(Render.el("p", "finding-why", `Agent ${top.agent}, ${top.field}.`));
      section.append(card);
    }
    return section;
  }

  /**
   * Draw what the peer can reach.
   *
   * :param report: The report.
   * :return: The element.
   */
  static reach(report) {
    const section = Render.el("section", "block");
    section.append(Render.el("h3", "", "What it can reach"));
    const reach = report.reach;
    const list = Render.el("ul");
    const add = (text) => list.append(Render.el("li", "", text));
    add(`Peer policy: ${reach.policy.mode || "not declared"}. Allowed peers: ${reach.policy.allowedPeers.length ? reach.policy.allowedPeers.join(", ") : "none listed"}.`);
    for (const peer of reach.peerNetworks) {
      add(`Calls another agent network: ${peer.url} (from agent ${peer.agent}).`);
    }
    for (const server of reach.mcpServers) {
      add(`Uses an MCP server: ${server.url}. ${server.tools ? `Limited to: ${server.tools.join(", ")}.` : "It does not limit the tools it may use."}`);
    }
    add(reach.siteActions.length
      ? `Site actions named in its manifest: ${reach.siteActions.join(", ")}. Their effects are in code we do not read.`
      : "No site actions named in its manifest.");
    if (reach.codeBundle) {
      add(`Ships code that runs in your browser: ${reach.codeBundle.url}. ${reach.codeBundle.pinned ? "The manifest pins its digest." : "No digest is pinned, so the code can change at any time."}`);
    }
    if (report.agents.length) {
      add(`Agents: ${report.agents.map((agent) => agent.name).join(", ")}.`);
    }
    if (reach.modelHint) {
      add(`Suggested model: ${reach.modelHint}. A hint only: the caller's own model is used.`);
    }
    section.append(list);
    return section;
  }

  /**
   * Draw the reasons points were lost.
   *
   * :param report: The report.
   * :return: The element.
   */
  static deductions(report) {
    const section = Render.el("section", "block");
    section.append(Render.el("h3", "", "Where points were lost"));
    if (report.verdict.deductions.length === 0) {
      section.append(Render.el("p", "", report.verdict.score === null ? "No score, because the files could not be read." : "No points lost."));
      return section;
    }
    const list = Render.el("ul");
    for (const item of report.verdict.deductions) {
      list.append(Render.el("li", "", `-${item.points}: ${item.reason}.`));
    }
    section.append(list);
    return section;
  }

  /**
   * Draw what the inspector cannot know.
   *
   * :param report: The report.
   * :return: The element.
   */
  static cannotKnow(report) {
    const section = Render.el("section", "block");
    section.append(Render.el("h3", "", "What we cannot know"));
    const list = Render.el("ul");
    for (const line of report.cannotKnow) {
      list.append(Render.el("li", "", line));
    }
    section.append(list);
    return section;
  }

  /**
   * Draw the files that were read.
   *
   * :param report: The report.
   * :return: The element.
   */
  static files(report) {
    const section = Render.el("section", "block");
    section.append(Render.el("h3", "", "Files we contacted"));
    const list = Render.el("ul");
    for (const file of report.files) {
      list.append(Render.el("li", "", `${file.url} (${file.ok ? `loaded, ${file.bytes} bytes` : `failed: ${file.kind}`})`));
    }
    if (report.files.length === 0) {
      list.append(Render.el("li", "", "None. Nothing was contacted."));
    }
    section.append(list);
    return section;
  }
}
