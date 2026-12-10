// Runs every check on one peer network and returns one report object. It contacts the
// peer's origin at most twice, with plain GET requests: the manifest, then the network
// definition. It never runs anything the peer publishes. The caller must have the
// visitor's consent before calling run().

import { PeerUrl } from "./peer-url.js";
import { SafeFetch } from "./safe-fetch.js";
import { Validate } from "./validate.js";
import { Reach } from "./reach.js";
import { Scan } from "./scan.js";
import { Score } from "./score.js";
import { RuntimeView } from "./runtime-view.js";

/**
 * Inspects a peer agent network from the caller's side.
 */
export class Inspector {
  /**
   * Inspect a peer.
   *
   * :param input: The pasted peer network URL.
   * :param options: {fetchFn, callerOrigin, checkCorsHeader}. fetchFn defaults to the
   *   global fetch. The last two are for tests that run outside a browser.
   * :return: The report: {input, peer, steps, files, issues, reach, agents, findings,
   *   verdict, cannotKnow, inspectedAt}.
   */
  static async run(input, options = {}) {
    const fetchFn = options.fetchFn || globalThis.fetch.bind(globalThis);
    const fetchOptions = { checkCorsHeader: Boolean(options.checkCorsHeader), callerOrigin: options.callerOrigin || null };
    const report = {
      input: String(input ?? ""),
      peer: null,
      steps: [],
      files: [],
      issues: [],
      reach: null,
      agents: [],
      findings: [],
      verdict: null,
      cannotKnow: Score.CANNOT_KNOW,
      inspectedAt: new Date().toISOString(),
    };
    const step = (id, title, status, detail) => report.steps.push({ id, title, status, detail });

    const peer = PeerUrl.parse(input);
    if (!peer.ok) {
      step("address", "Peer address", "fail", peer.reason);
      report.verdict = Score.compute({ loaded: false });
      return report;
    }
    report.peer = peer;
    step("address", "Peer address", "pass", `Network "${peer.networkName}" on ${peer.origin}. Its manifest should be at ${peer.manifestUrl}.`);

    if (peer.secure) {
      step("transport", "Connection security", peer.url.startsWith("https:") ? "pass" : "warn",
        peer.url.startsWith("https:") ? "Served over HTTPS." : "Plain http on this machine's own address, which the spec allows for local development.");
    } else {
      step("transport", "Connection security", "fail", "Plain http on a public address. The spec requires HTTPS outside local development.");
    }

    const manifestResult = await Inspector.load(fetchFn, peer.manifestUrl, fetchOptions, report, step, "manifest", "Manifest loads");
    if (!manifestResult) {
      report.reach = Inspector.emptyReach();
      report.verdict = Score.compute({ loaded: false });
      return report;
    }
    const manifest = manifestResult.json;
    const checked = Validate.manifest(manifest, peer.networkName);
    report.issues.push(...checked.issues);
    Inspector.stepFromIssues(step, "manifest_valid", "Manifest is valid", checked.issues,
      checked.entry ? `Found the network "${peer.networkName}" with front agent "${checked.entry.front_man}".` : "");
    if (!checked.entry || typeof checked.entry.hocon !== "string") {
      report.reach = Inspector.emptyReach();
      report.verdict = Score.compute({ loaded: false });
      return report;
    }

    const definitionUrl = PeerUrl.resolve(checked.entry.hocon, peer.siteBase);
    if (!definitionUrl) {
      report.issues.push(Validate.issue("error", "definition-url", `The manifest's network location "${checked.entry.hocon}" is not an http or https address.`));
      step("network_fetch", "Network definition loads", "fail", `The manifest's network location "${checked.entry.hocon}" is not an http or https address.`);
      report.reach = Inspector.emptyReach();
      report.verdict = Score.compute({ loaded: false });
      return report;
    }
    if (new URL(definitionUrl).origin !== peer.origin) {
      // Spec 3.2 step 6 allows it, but it is a second origin for the visitor to know about.
      const other = new URL(definitionUrl).origin;
      report.issues.push(Validate.issue("warn", "definition-other-origin", `The network file is hosted on a different origin (${other}), which the visitor did not agree to contact.`));
      step("network_origin", "Network file origin", "warn", `The manifest points to ${other}, a different origin. We did not contact it. Inspect that address on its own if you want to see it.`);
      report.verdict = Score.compute({ loaded: false });
      report.reach = Inspector.emptyReach();
      return report;
    }
    const definitionResult = await Inspector.load(fetchFn, definitionUrl, { ...fetchOptions, parse: RuntimeView.parse }, report, step, "network_fetch", "Network definition loads");
    if (!definitionResult) {
      report.reach = Inspector.emptyReach();
      report.verdict = Score.compute({ loaded: false });
      return report;
    }

    // Check what the runtime would run, not the raw file. See runtime-view.js.
    const view = RuntimeView.prepare(definitionResult.json);
    if (view.problem) {
      report.issues.push(Validate.issue("error", view.problem.code, view.problem.message));
      step("network_valid", "Network definition is valid", "fail", view.problem.message);
      report.reach = Inspector.emptyReach();
      report.verdict = Score.compute({ loaded: false });
      return report;
    }
    const definition = view.definition;
    const network = Validate.network(definition, checked.entry.front_man);
    report.issues.push(...network.issues);
    report.agents = network.agents.map(Inspector.publicAgent);
    Inspector.stepFromIssues(step, "network_valid", "Network definition is valid", network.issues,
      `${network.agents.length} agent${network.agents.length === 1 ? "" : "s"}: ${network.agents.map((agent) => agent.name).join(", ")}.`);

    report.reach = Reach.collect(manifest, definition, network.agents);
    Inspector.reachSteps(step, report.reach, peer);

    report.findings = Scan.definition(definition, network.agents, peer.origin, report.reach.siteActions);
    if (report.findings.length === 0) {
      step("scan", "Instruction scan", "pass", "No manipulation, secret requests or hidden text found in the published instructions. This does not prove they are honest.");
    } else {
      const high = report.findings.filter((finding) => finding.severity === "high").length;
      step("scan", "Instruction scan", high > 0 ? "fail" : "warn", `${report.findings.length} finding${report.findings.length === 1 ? "" : "s"}, ${high} high risk. The matched sentences are listed below.`);
    }

    const hasModelErrors = network.issues.some((issue) => issue.level === "error");
    report.verdict = Score.compute({
      loaded: network.agents.length > 0,
      issues: report.issues,
      findings: report.findings,
      reach: report.reach,
      peer,
    });
    if (hasModelErrors && report.verdict.level === "ok") {
      report.verdict.level = "review";
    }
    return report;
  }

  /**
   * Fetch one file, record it, and add its step.
   *
   * :return: The fetch result when it worked, otherwise null.
   */
  static async load(fetchFn, url, fetchOptions, report, step, id, title) {
    const result = await SafeFetch.getJson(fetchFn, url, fetchOptions);
    report.files.push({ url, ok: result.ok, kind: result.ok ? "ok" : result.kind, status: result.status ?? null, bytes: result.bytes ?? null });
    if (!result.ok) {
      report.issues.push(Validate.issue("error", `${id}-failed`, result.message));
      step(id, title, "fail", result.message);
      return null;
    }
    step(id, title, "pass", `Loaded ${url} (${result.bytes} bytes).`);
    return result;
  }

  /**
   * Add one step that summarises a group of issues.
   *
   * :param step: The step recorder.
   * :param id: The step id.
   * :param title: The step title.
   * :param issues: The issues for this step.
   * :param okDetail: What to say when there are none.
   */
  static stepFromIssues(step, id, title, issues, okDetail) {
    const errors = issues.filter((issue) => issue.level === "error");
    const warnings = issues.filter((issue) => issue.level === "warn");
    if (errors.length) {
      step(id, title, "fail", errors.map((issue) => issue.message).join(" "));
    } else if (warnings.length) {
      step(id, title, "warn", `${okDetail} ${warnings.map((issue) => issue.message).join(" ")}`.trim());
    } else {
      step(id, title, "pass", okDetail);
    }
  }

  /**
   * Add the steps that describe reach, limits and policy.
   *
   * :param step: The step recorder.
   * :param reach: The reach summary.
   * :param peer: The parsed peer address.
   */
  static reachSteps(step, reach, peer) {
    const parts = [];
    parts.push(`${reach.peerNetworks.length} other peer network${reach.peerNetworks.length === 1 ? "" : "s"}`);
    parts.push(`${reach.mcpServers.length} MCP server${reach.mcpServers.length === 1 ? "" : "s"}`);
    parts.push(`${reach.siteActions.length} site action${reach.siteActions.length === 1 ? "" : "s"} named`);
    const wide = reach.policy.mode === "open" || reach.mcpServers.some((server) => !server.tools);
    step("reach", "What it can reach", wide ? "warn" : "info", `It lists ${parts.join(", ")}. Peer policy: ${reach.policy.mode || "not declared"}.`);
    step("limits", "Declared limits", reach.maxSteps === null ? "warn" : "pass",
      reach.maxSteps === null
        ? "It declares no step limit. The caller's own limits still apply when it runs in a browser."
        : `It declares a limit of ${reach.maxSteps} steps per agent. The caller's limit takes precedence.`);
    if (reach.codeBundle) {
      step("code", "Code it ships", "warn", `The manifest ships a code file (${reach.codeBundle.url}) that the runtime runs in your browser, in a sandbox. We did not read or run it.`);
    }
    if (reach.privateContext.length > 0) {
      step("private_context", "Private context rules", "info", `Mentions private-context fields at: ${reach.privateContext.join(", ")}.`);
    }
    if (!peer.secure) {
      return;
    }
  }

  /**
   * Describe an agent for the report without its full instructions.
   *
   * :param agent: The summary from Validate.
   * :return: The public summary.
   */
  static publicAgent(agent) {
    return {
      name: agent.name,
      description: agent.description,
      calls: agent.local,
      peers: agent.peers,
      mcp: agent.mcp.map((server) => server.url),
      coded: agent.coded,
    };
  }

  /**
   * An empty reach for a peer that could not be read.
   *
   * :return: The empty reach.
   */
  static emptyReach() {
    return {
      policy: { declared: false, mode: null, allowedPeers: [], denyOrigins: [] },
      peerNetworks: [],
      mcpServers: [],
      siteActions: [],
      codeBundle: null,
      privateContext: [],
      maxSteps: null,
      modelHint: null,
    };
  }
}
