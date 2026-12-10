// What a peer's network can reach once it runs in a caller's browser: other peer
// networks, MCP servers, the site's own actions, and any private-context rules. All of
// it is read from public files. Nothing is executed.

import { PeerUrl } from "./peer-url.js";

/**
 * Collects the reach of a peer from its manifest and network summary.
 */
export class Reach {
  /**
   * Collect everything the peer's files say it can reach.
   *
   * :param manifest: The parsed manifest.
   * :param definition: The parsed network definition.
   * :param agents: Agent summaries from Validate.network.
   * :return: {policy, peerNetworks, mcpServers, siteActions, codeBundle, privateContext,
   *   maxSteps, modelHint}.
   */
  static collect(manifest, definition, agents) {
    const policy = Reach.policy(manifest);
    const peerNetworks = [];
    const mcpServers = [];
    for (const agent of agents) {
      for (const url of agent.peers) {
        const parsed = PeerUrl.parse(url);
        peerNetworks.push({ agent: agent.name, url, origin: parsed.ok ? parsed.origin : null });
      }
      for (const server of agent.mcp) {
        const parsed = PeerUrl.parse(server.url);
        mcpServers.push({
          agent: agent.name,
          url: server.url,
          origin: parsed.ok ? parsed.origin : null,
          // An MCP descriptor may restrict the tool names it exposes (spec 2.1).
          tools: server.tools,
        });
      }
    }
    const actions = manifest && manifest.actions && typeof manifest.actions === "object" ? manifest.actions : {};
    return {
      policy,
      peerNetworks,
      mcpServers,
      siteActions: Array.isArray(actions.agentTools) ? actions.agentTools.map(String) : [],
      codeBundle: Reach.codeBundle(manifest),
      privateContext: Reach.findPrivateContext(definition),
      maxSteps: definition && typeof definition.max_steps === "number" ? definition.max_steps : null,
      modelHint: definition && definition.llm_config && typeof definition.llm_config.model_name === "string"
        ? definition.llm_config.model_name
        : null,
    };
  }

  /**
   * Read the peer's declared policy for contacting other sites.
   *
   * :param manifest: The parsed manifest.
   * :return: {mode, allowedPeers, denyOrigins, declared}.
   */
  static policy(manifest) {
    const policy = manifest && typeof manifest.peer_policy === "object" && manifest.peer_policy ? manifest.peer_policy : null;
    return {
      declared: Boolean(policy),
      mode: policy && typeof policy.mode === "string" ? policy.mode : null,
      allowedPeers: manifest && Array.isArray(manifest.allowed_peers) ? manifest.allowed_peers.map(String) : [],
      denyOrigins: policy && Array.isArray(policy.deny_origins) ? policy.deny_origins.map(String) : [],
    };
  }

  /**
   * Find the code file a manifest asks the runtime to run.
   *
   * :param manifest: The parsed manifest.
   * :return: {url, pinned}, or null. pinned means the manifest names a digest, so the
   *   runtime refuses the file if it changes without the manifest changing.
   */
  static codeBundle(manifest) {
    const bundle = manifest?.coded_tools?.bundle;
    return bundle ? { url: String(bundle), pinned: Boolean(manifest.coded_tools.integrity) } : null;
  }

  /**
   * List places where the network talks about private context.
   *
   * The spec says private data is deny-by-default across agent-site boundaries and that a
   * network must name the fields it lets through. The exact key names come from the Neuro
   * SAN format, so this looks for the likely ones and lists where they appear. Confirm
   * the names against the Neuro SAN reference before relying on this list.
   *
   * :param definition: The parsed network definition.
   * :return: A list of key paths, such as "tools[1].allow.to_upstream".
   */
  static findPrivateContext(definition) {
    const found = [];
    const walk = (value, path) => {
      if (Array.isArray(value)) {
        value.forEach((item, index) => walk(item, `${path}[${index}]`));
      } else if (value && typeof value === "object") {
        for (const [key, child] of Object.entries(value)) {
          const next = path ? `${path}.${key}` : key;
          if (/sly_data|private_context|^allow$|^allow_/i.test(key)) {
            found.push(next);
          }
          walk(child, next);
        }
      }
    };
    walk(definition, "");
    return found;
  }
}
