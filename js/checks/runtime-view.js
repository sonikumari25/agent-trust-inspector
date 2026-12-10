// A peer's network file is not what its model reads. Before a run, the runtime parses the
// file as HOCON, replaces {placeholder} text from "commondefs" and copies top-level
// defaults onto each agent. If we checked the raw file, a peer could hide anything in
// that gap. So we call the runtime's own code and check its result.
//
// The two imports from runtime/ are Cognizant's code, used unchanged.

import { parseHocon } from "../../runtime/hocon.js";
import { filterConfig } from "../../runtime/kernel.js";

/**
 * Turns a peer's network file into the data the runtime would run.
 */
export class RuntimeView {
  /** The most text we let a file expand to. Real networks are far smaller. */
  static MAX_EXPANDED_CHARS = 4 * 1024 * 1024;

  /** The top-level keys the runtime copies onto every agent. */
  static COPIED_KEYS = ["llm_config", "verbose", "max_steps", "max_iterations", "max_execution_seconds", "max_attempts", "error_formatter", "error_fragments"];

  /** The runtime's parser, which also accepts comments and merges repeated keys. */
  static parse = parseHocon;

  /**
   * Apply the runtime's own preparation to a parsed network file.
   *
   * :param raw: The parsed file.
   * :return: {definition} on success, or {problem: {code, message}}.
   */
  static prepare(raw) {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      return { definition: raw };
    }
    try {
      // Measure before expanding: a tiny file can ask for gigabytes of text.
      if (RuntimeView.expandedSize(raw) > RuntimeView.MAX_EXPANDED_CHARS) {
        return {
          problem: {
            code: "network-expands-too-large",
            message: "The network file repeats placeholders or defaults so often that it expands to a huge size, so it was not expanded or checked.",
          },
        };
      }
      return { definition: filterConfig(raw) };
    } catch {
      return {
        problem: {
          code: "network-unreadable-by-runtime",
          message: "The runtime's own loader cannot process this network file, so it could not be checked.",
        },
      };
    }
  }

  /**
   * Estimate how many characters the file holds after expansion, without expanding it.
   *
   * :param raw: The parsed file.
   * :return: The estimated size.
   */
  static expandedSize(raw) {
    const texts = raw.commondefs?.replacement_strings || {};
    const values = raw.commondefs?.replacement_values || {};
    const length = (value) => (JSON.stringify(value) || "").length;
    const textLengths = new Map(Object.entries(texts).map(([key, value]) => [key, length(value)]));
    const valueLengths = new Map(Object.entries(values).map(([key, value]) => [key, length(value)]));
    const size = (value) => {
      if (typeof value === "string") {
        if (valueLengths.has(value)) {
          return valueLengths.get(value);
        }
        let total = value.length;
        for (const match of value.matchAll(/\{([A-Za-z0-9_]+)\}/g)) {
          total += textLengths.get(match[1]) || 0;
        }
        return total;
      }
      if (typeof value !== "object" || value === null) {
        return 1;
      }
      return Object.entries(value).reduce((total, [key, child]) => total + key.length + size(child), 1);
    };
    const agents = Array.isArray(raw.tools) ? raw.tools.length : 0;
    const copied = RuntimeView.COPIED_KEYS.filter((key) => key in raw).reduce((total, key) => total + size(raw[key]), 0);
    return size(raw) + copied * agents;
  }
}
