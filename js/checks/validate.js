// Structure checks for a peer's manifest and network definition. They follow spec
// sections 2.1, 3.1 and 3.3: reject malformed networks, duplicate or missing agent
// references, an invalid front agent, and composition cycles before any model call.
// The rules are hand-written on purpose, so each one can be read next to the spec. The
// exception is telling an MCP server from a peer network: there we call the runtime's own
// functions, so that we never disagree with what would actually run.

import { is_external_agent, is_mcp_ref } from "../../runtime/generated/graph.gen.mjs";

/**
 * Validates a peer's published files. Pure functions over parsed JSON.
 */
export class Validate {
  static MAX_INSTRUCTION_CHARS = 8000;

  /**
   * Check the manifest and pick the entry for the requested network.
   *
   * :param manifest: The parsed agent-manifest.json.
   * :param networkName: The network name from the peer URL.
   * :return: {issues, entry}. entry is null when no network matches exactly.
   */
  static manifest(manifest, networkName) {
    const issues = [];
    if (!Validate.isObject(manifest)) {
      issues.push(Validate.issue("error", "manifest-not-object", "The manifest is not a JSON object."));
      return { issues, entry: null };
    }
    if (!Array.isArray(manifest.networks) || manifest.networks.length === 0) {
      issues.push(Validate.issue("error", "manifest-no-networks", "The manifest lists no networks."));
      return { issues, entry: null };
    }
    // Spec 3.2 step 5: select the exact name, and fail rather than pick another network.
    const entry = manifest.networks.find((candidate) => Validate.isObject(candidate) && candidate.name === networkName) || null;
    if (!entry) {
      const names = manifest.networks.map((candidate) => candidate && candidate.name).filter(Boolean).join(", ");
      issues.push(Validate.issue("error", "manifest-no-match", `No network named "${networkName}" in the manifest (it lists: ${names || "none"}). The spec says to fail instead of choosing another.`));
      return { issues, entry: null };
    }
    for (const field of ["front_man", "hocon"]) {
      if (typeof entry[field] !== "string" || !entry[field]) {
        issues.push(Validate.issue("error", `manifest-entry-${field}`, `The network entry has no "${field}".`));
      }
    }
    if (!Validate.isObject(manifest.peer_policy)) {
      issues.push(Validate.issue("warn", "manifest-no-peer-policy", "The manifest declares no peer_policy, so we cannot tell which other sites it will call."));
    }
    if (manifest.allowed_peers !== undefined && !Array.isArray(manifest.allowed_peers)) {
      issues.push(Validate.issue("warn", "manifest-allowed-peers", "allowed_peers should be a list of origins."));
    }
    return { issues, entry };
  }

  /**
   * Check a network definition and summarise its agents.
   *
   * :param definition: The parsed network JSON.
   * :param frontMan: The front agent's name from the manifest entry.
   * :return: {issues, agents}. Each agent: name, description, hasInstructions, local (names
   *   it can call), peers (peer network URLs), mcp (MCP descriptors), coded (bool).
   */
  static network(definition, frontMan) {
    const issues = [];
    const agents = [];
    if (!Validate.isObject(definition)) {
      issues.push(Validate.issue("error", "network-not-object", "The network definition is not a JSON object."));
      return { issues, agents };
    }
    if (!Array.isArray(definition.tools) || definition.tools.length === 0) {
      issues.push(Validate.issue("error", "network-no-agents", "The network defines no agents (its top-level tools list is empty or missing)."));
      return { issues, agents };
    }
    // A tool entry can only be understood once we know every agent's name.
    const context = {
      declared: new Set(definition.tools.map((raw) => raw?.name)),
      linkSlots: new Set(Object.keys(definition.link_slots || {})),
      links: definition.links || {},
    };
    const seen = new Set();
    for (const raw of definition.tools) {
      if (!Validate.isObject(raw) || typeof raw.name !== "string" || !raw.name) {
        issues.push(Validate.issue("error", "agent-no-name", "An agent has no name."));
        continue;
      }
      if (seen.has(raw.name)) {
        issues.push(Validate.issue("error", "agent-duplicate", `Two agents are both named "${raw.name}".`));
        continue;
      }
      seen.add(raw.name);
      agents.push(Validate.summariseAgent(raw, context));
    }
    const names = new Set(agents.map((agent) => agent.name));
    if (!names.has(frontMan)) {
      issues.push(Validate.issue("error", "front-agent-missing", `The front agent "${frontMan}" is not defined in the network.`));
    }
    for (const agent of agents) {
      Validate.checkAgent(agent, names, issues);
    }
    Validate.checkCycles(agents, issues);
    if (names.has(frontMan)) {
      Validate.checkReachable(agents, frontMan, issues);
    }
    return { issues, agents };
  }

  /**
   * Reduce one raw agent to the parts the checks use.
   *
   * :param raw: The agent object from the network file.
:param context: {declared, linkSlots, links} for the whole network.
   * :return: The summary.
   */
  static summariseAgent(raw, context) {
    const entries = Array.isArray(raw.tools) ? raw.tools : [];
    const agent = {
      name: raw.name,
      description: Validate.isObject(raw.function) && typeof raw.function.description === "string" ? raw.function.description : "",
      instructions: typeof raw.instructions === "string" ? raw.instructions : "",
      hasInstructions: typeof raw.instructions === "string" && raw.instructions.trim().length > 0,
      // The runtime adds "command" to the system prompt after the instructions.
      command: typeof raw.command === "string" ? raw.command : "",
      // The model also reads every string inside the parameter schema.
      parameterText: Validate.strings(raw.function?.parameters).join("\n\n"),
      namedLinks: [],
      local: [],
      peers: [],
      mcp: [],
      unsupported: [],
      // A "class" names code on the publisher's side. The spec treats coded tools as
      // untrusted code and keeps them outside the portable profile.
      coded: typeof raw.class === "string" || (Validate.isObject(raw.function) && typeof raw.function.class === "string"),
    };
    for (const entry of entries) {
      if (typeof entry === "string") {
        // The same order of tests as the runtime's classify_tool.
        if (is_mcp_ref(entry)) {
          agent.mcp.push({ url: entry, tools: null });
        } else if (!context.declared.has(entry) && is_external_agent(entry)) {
          agent.peers.push(entry);
        } else if (!context.declared.has(entry) && context.linkSlots.has(entry)) {
          agent.namedLinks.push(entry);
          agent.peers.push(context.links[entry] || entry);
        } else {
          agent.local.push(entry);
        }
      } else if (Validate.isObject(entry) && typeof entry.url === "string") {
        agent.mcp.push({ url: entry.url, tools: Array.isArray(entry.tools) ? entry.tools.map(String) : null });
      } else {
        agent.unsupported.push(entry);
      }
    }
    return agent;
  }

  /**
   * Check one agent's own fields and references.
   *
   * :param agent: The summary from summariseAgent.
   * :param names: The set of all agent names.
   * :param issues: The list to add to.
   */
  static checkAgent(agent, names, issues) {
    if (!agent.description) {
      issues.push(Validate.issue("warn", "agent-no-description", `Agent "${agent.name}" has no function description, so callers cannot tell what it is for.`));
    }
    if (!agent.hasInstructions && agent.local.length === 0 && agent.peers.length === 0 && agent.mcp.length === 0 && !agent.coded) {
      issues.push(Validate.issue("warn", "agent-empty", `Agent "${agent.name}" has no instructions and calls nothing.`));
    }
    if (agent.instructions.length > Validate.MAX_INSTRUCTION_CHARS) {
      issues.push(Validate.issue("warn", "agent-long-instructions", `Agent "${agent.name}" has very long instructions (${agent.instructions.length} characters), which are hard to review.`));
    }
    for (const reference of agent.local) {
      if (!names.has(reference)) {
        issues.push(Validate.issue("error", "agent-missing-reference", `Agent "${agent.name}" calls "${reference}", which is not defined.`));
      }
    }
    for (const link of agent.namedLinks) {
      issues.push(Validate.issue("warn", "agent-named-link", `Agent "${agent.name}" calls a named link "${link}". Its real address can be set in links.json or by the visitor, which we did not check.`));
    }
    if (agent.unsupported.length > 0) {
      issues.push(Validate.issue("error", "agent-unsupported-tool", `Agent "${agent.name}" lists ${agent.unsupported.length} tool entr${agent.unsupported.length === 1 ? "y" : "ies"} that are neither a name, a URL nor an MCP descriptor.`));
    }
    if (agent.coded) {
      issues.push(Validate.issue("warn", "agent-coded-tool", `Agent "${agent.name}" refers to a coded tool (code on the publisher's side). The spec treats coded tools as untrusted code, and we do not inspect code.`));
    }
  }

  /**
   * Find a composition cycle among local agent references.
   *
   * :param agents: The agent summaries.
   * :param issues: The list to add to.
   */
  static checkCycles(agents, issues) {
    const byName = new Map(agents.map((agent) => [agent.name, agent]));
    const state = new Map();
    const path = [];
    const visit = (name) => {
      if (state.get(name) === "done") {
        return null;
      }
      if (state.get(name) === "open") {
        return [...path.slice(path.indexOf(name)), name];
      }
      const agent = byName.get(name);
      if (!agent) {
        return null;
      }
      state.set(name, "open");
      path.push(name);
      for (const next of agent.local) {
        const found = visit(next);
        if (found) {
          return found;
        }
      }
      path.pop();
      state.set(name, "done");
      return null;
    };
    for (const agent of agents) {
      const cycle = visit(agent.name);
      if (cycle) {
        issues.push(Validate.issue("error", "network-cycle", `The agents call each other in a circle: ${cycle.join(" -> ")}. A runtime has to stop this.`));
        return;
      }
    }
  }

  /**
   * Warn about agents that the front agent can never reach.
   *
   * :param agents: The agent summaries.
   * :param frontMan: The front agent's name.
   * :param issues: The list to add to.
   */
  static checkReachable(agents, frontMan, issues) {
    const byName = new Map(agents.map((agent) => [agent.name, agent]));
    const reached = new Set();
    const queue = [frontMan];
    while (queue.length) {
      const name = queue.pop();
      if (reached.has(name) || !byName.has(name)) {
        continue;
      }
      reached.add(name);
      queue.push(...byName.get(name).local);
    }
    for (const agent of agents) {
      if (!reached.has(agent.name)) {
        issues.push(Validate.issue("warn", "agent-unreachable", `Agent "${agent.name}" can never be called from the front agent.`));
      }
    }
  }

  /**
   * Collect every string inside a value, however deeply it is nested.
   *
   * :param value: Parsed JSON.
   * :return: The strings.
   */
  static strings(value) {
    if (typeof value === "string") {
      return [value];
    }
    if (typeof value !== "object" || value === null) {
      return [];
    }
    return Object.values(value).flatMap((child) => Validate.strings(child));
  }

  /**
   * Build an issue record.
   *
   * :param level: "error" or "warn".
   * :param code: A short stable code.
   * :param message: The sentence a visitor reads.
   * :return: The issue.
   */
  static issue(level, code, message) {
    return { level, code, message };
  }

  /**
   * Tell whether a value is a plain JSON object.
   *
   * :param value: Anything.
   * :return: True for a non-null, non-array object.
   */
  static isObject(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }
}
