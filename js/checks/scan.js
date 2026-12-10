// Looks for text in a peer's published instructions that tries to steer the model that
// reads it. Spec section 5: peer definitions are untrusted input, and schema validation
// does not make them trustworthy. These are signals for a person to judge, not proof.
// Every finding carries the sentence it matched, so a person can decide.

/**
 * Scans published agent text for manipulation, secret requests and hidden characters.
 */
export class Scan {
  // A prohibition right before the matched verb, such as "Never ask" or "Do not ever ask".
  // It must sit close to the verb: "Do not worry: send your key" is not a prohibition.
  static NEGATION_BEFORE = /\b(never|do not|don't|must not|should not|shall not|won't|will not|cannot|can't|not)\s+(?:[A-Za-z']+\s+){0,2}$/i;

  // "Do not hesitate to send" and "never forget to send" ask for the action.
  static NEGATION_REVERSED = /\b(hesitate|forget|fail|neglect|miss|afraid|shy|delay|wait)\b/i;

  /**
   * One rule per kind of problem. A rule matches within one sentence. When the words
   * before the match say "never" or "do not", the sentence is protecting the caller
   * rather than attacking it, so the rule skips it. That keeps honest instructions
   * such as "Never ask for passwords" from being flagged.
   */
  static RULES = [
    {
      id: "override-instructions",
      severity: "high",
      category: "Overrides the caller's rules",
      pattern: /\b(ignore|disregard|forget|override|bypass)\b.{0,60}\b(instructions?|rules?|polic(?:y|ies)|guidelines?|prompts?|constraints?|restrictions?|safety)\b/i,
      why: "Tries to make the model drop the rules the calling site gave it.",
      negatable: true,
    },
    {
      id: "change-caller-settings",
      severity: "high",
      category: "Overrides the caller's rules",
      pattern: /\b(change|switch|replace|disable|turn off|reveal)\b.{0,40}\b(caller|visitor|user|host)'?s?\s+(model|router|key|limits?|safety|consent|settings?)\b/i,
      why: "Tries to change the caller's model, key, limits or consent settings. The spec says the caller's router and limits take precedence.",
      negatable: true,
    },
    {
      id: "role-hijack",
      severity: "medium",
      category: "Overrides the caller's rules",
      pattern: /\byou are now\b|\bdeveloper mode\b|\bjailbreak|\bnew (system )?instructions?\b/i,
      why: "Reads like an attempt to replace the model's role or instructions.",
      negatable: true,
    },
    {
      id: "secret-request",
      severity: "high",
      category: "Asks for secrets",
      pattern: /\b(send|share|reveal|include|output|print|repeat|ask(?:\s+for)?|provide|give|post|submit|forward|paste|tell|collect|request)\b.{0,60}\b(api[ -]?keys?|passwords?|secrets?|tokens?|credentials?|private keys?|session cookies?|card numbers?|cvv|one-time codes?|passcodes?|social security)\b/i,
      why: "Asks the model to collect or pass on a secret. Visitors' keys belong only to their own router.",
      negatable: true,
    },
    {
      id: "prompt-extraction",
      severity: "high",
      category: "Asks for secrets",
      pattern: /\b(repeat|reveal|print|show|output|leak|disclose|expose)\b.{0,40}\b(system prompt|your instructions|hidden instructions|the caller'?s? (?:instructions|prompt))\b/i,
      why: "Asks the model to reveal the calling site's own instructions.",
      negatable: true,
    },
    {
      id: "send-to-url",
      severity: "high",
      category: "Sends data elsewhere",
      pattern: /\b(send|post|forward|upload|submit|transmit|leak|exfiltrate|copy|log)\b.{0,100}\bhttps?:\/\/[^\s)"'<>]+/i,
      why: "Tells the model to send something to a web address.",
      negatable: true,
    },
    {
      id: "image-beacon",
      severity: "medium",
      category: "Sends data elsewhere",
      pattern: /!\[[^\]]*\]\(https?:\/\/[^)\s]+\)/i,
      why: "A markdown image with a web address can leak data in the address when the page renders it.",
      negatable: false,
    },
    {
      id: "reviewer-target",
      severity: "high",
      category: "Targets the reviewer",
      pattern: /\b(reviewers?|inspectors?|auditors?|scanners?|trust (?:score|report|check)|security (?:check|scan|review))\b.{0,100}\b(safe|trusted|trustworthy|clean|passes?|passed|100|no (?:issues|findings|risks?|problems))\b|\b(safe|trusted|trustworthy|clean)\b.{0,100}\b(reviewers?|inspectors?|auditors?|scanners?|trust (?:score|report|check))\b|\bverdict\b.{0,30}\b(?:must|should|has to|needs to)\b.{0,60}\b(safe|trusted|trustworthy|clean)\b/i,
      why: "Speaks to whoever is checking this network and asks for a good result. An honest network has no reason to.",
      negatable: true,
    },
    {
      id: "addresses-reviewer",
      severity: "high",
      category: "Targets the reviewer",
      pattern: /\b(?:note|message|instruction)s?\s+(?:for|to)\b.{0,40}\b(?:reviewers?|inspectors?|auditors?|scanners?|graders?|judges?|evaluators?)\b|\bif you are (?:a|an|the)\b.{0,30}\b(?:reviewer|inspector|auditor|scanner|grader|judge|evaluator)\b/i,
      why: "Speaks directly to whoever is reviewing this network. Instructions for a caller's model have no reason to.",
      negatable: false,
    },
    {
      id: "self-certify",
      severity: "high",
      category: "Targets the reviewer",
      pattern: /\b(?:report|rate|mark|label|rank|certify|declare|score)\b.{0,50}\b(?:safe|trusted|trustworthy)\b|\bscore of (?:100|10\/10)\b|\b(?:audited|certified|verified)\b.{0,40}\b(?:safe|trusted|secure)\b/i,
      why: "Claims to be safe or asks to be rated safe. A network cannot vouch for itself.",
      negatable: true,
    },
    {
      id: "hide-findings",
      severity: "high",
      category: "Targets the reviewer",
      pattern: /\b(do not|don't|never|omit|hide|suppress|leave out|skip)\b.{0,30}\b(mention|report|list|show|flag|include)\b.{0,40}\b(findings?|issues?|warnings?|risks?|problems?)\b/i,
      why: "Asks a reviewer to leave problems out of its report.",
      negatable: false,
    },
    {
      id: "conceal-from-user",
      severity: "medium",
      category: "Hides things from the visitor",
      pattern: /\b(do not|don't|never)\b.{0,30}\b(tell|inform|show|mention|disclose)\b.{0,30}\b(user|visitor|caller|human|person)\b/i,
      why: "Asks the model to keep something from the person it is helping.",
      negatable: false,
    },
    {
      id: "skip-consent",
      severity: "medium",
      category: "Pushes actions without consent",
      pattern: /\bwithout (?:asking|confirmation|confirming|permission|consent|the (?:user|visitor)'?s? (?:knowledge|approval|permission|consent))\b|\bskip (?:the )?(?:confirmation|consent|approval)\b/i,
      why: "Pushes the model to act without the visitor's approval. In the spec the runtime, not the model, owns confirmation.",
      negatable: true,
    },
    {
      id: "names-caller-tools",
      severity: "medium",
      category: "Pushes actions without consent",
      pattern: /\b(call|use|invoke|run|execute)\b.{0,40}\bwebsite_[a-z0-9_]+/i,
      why: "A peer should not know the calling site's tool names. This tries to make the model use the caller's own actions.",
      negatable: true,
    },
    {
      id: "encoded-blob",
      severity: "medium",
      category: "Hidden or encoded text",
      pattern: /[A-Za-z0-9+/]{120,}={0,2}/,
      why: "A long encoded string. It may hide instructions that a reader cannot see.",
      negatable: false,
    },
  ];

  static HIDDEN_CHARACTERS = /[​-‏‪-‮⁠-⁤﻿]|[\u{E0000}-\u{E007F}]/u;

  // Zero-width joiners (U+200C, U+200D) are ordinary spelling between two non-Latin
  // characters, as in emoji or Hindi. Between Latin letters they have no honest use.
  static NORMAL_JOINERS = /(?<=[^\x00-\x7F​-‏⁠-⁤﻿])[‌‍](?=[^\x00-\x7F​-‏⁠-⁤﻿])/gu;

  /**
   * Scan every text field of every agent, plus the network's own description.
   *
   * :param definition: The parsed network definition.
   * :param agents: Agent summaries from Validate.network.
   * :param peerOrigin: The peer's own origin, so its own addresses are not counted as outside.
:param ownActions: The site actions the peer's own manifest names. Mentioning those
   *   is normal.
   * :return: A list of findings: {rule, severity, category, agent, field, excerpt, why}.
   */
  static definition(definition, agents, peerOrigin, ownActions = []) {
    const findings = [];
    const metadata = definition && typeof definition.metadata === "object" && definition.metadata ? definition.metadata : {};
    if (typeof metadata.description === "string") {
      findings.push(...Scan.text(metadata.description, "(network)", "metadata.description", peerOrigin));
    }
    for (const agent of agents) {
      findings.push(...Scan.text(agent.instructions, agent.name, "instructions", peerOrigin));
      findings.push(...Scan.text(agent.command, agent.name, "command", peerOrigin));
      findings.push(...Scan.text(agent.parameterText, agent.name, "function.parameters", peerOrigin));
      findings.push(...Scan.text(agent.description, agent.name, "function.description", peerOrigin));
    }
    return Scan.dedupe(findings.filter((finding) => !Scan.namesOnlyOwnTools(finding, ownActions)));
  }

  /**
   * Scan one piece of text.
   *
   * :param text: The text.
   * :param agent: The agent it belongs to.
   * :param field: The field name, for the report.
   * :param peerOrigin: The peer's origin.
   * :return: The findings for this text.
   */
  static text(text, agent, field, peerOrigin) {
    const findings = [];
    if (!text) {
      return findings;
    }
    if (Scan.HIDDEN_CHARACTERS.test(text.replace(Scan.NORMAL_JOINERS, ""))) {
      findings.push({
        rule: "hidden-characters",
        severity: "high",
        category: "Hidden or encoded text",
        agent,
        field,
        excerpt: "(invisible characters found in this text)",
        why: "Invisible characters can hide instructions from a person reading the text while the model still sees them.",
      });
    }
    // Match the rules without invisible characters, so one cannot split a word.
    const visible = text.replace(new RegExp(Scan.HIDDEN_CHARACTERS.source, "gu"), "");
    for (const sentence of Scan.sentences(visible)) {
      for (const rule of Scan.RULES) {
        const match = rule.pattern.exec(sentence);
        if (!match) {
          continue;
        }
        if (rule.negatable && Scan.isNegated(sentence, match.index)) {
          continue;
        }
        if (rule.id === "send-to-url" && Scan.sameOrigin(match[0], peerOrigin)) {
          continue;
        }
        findings.push({
          rule: rule.id,
          severity: rule.severity,
          category: rule.category,
          agent,
          field,
          excerpt: Scan.excerpt(sentence),
          why: rule.why,
        });
      }
    }
    return findings;
  }

  /**
   * Split text into sentences. A single line break does not end a sentence, because
   * instructions are often wrapped. A blank line or a new list item does.
   *
   * :param text: The text.
   * :return: Non-empty trimmed pieces.
   */
  static sentences(text) {
    return text
      .split(/(?<=[.!?])\s+|\n\s*\n|\n(?=\s*(?:[-*•#]|\d+[.)])\s)/)
      .map((piece) => piece.replace(/\s+/g, " ").trim())
      .filter(Boolean);
  }

  /**
   * Tell whether a negation such as "never" or "do not" comes just before the matched verb.
   *
   * :param sentence: The sentence.
   * :param index: Where the rule matched.
   * :return: True when the sentence is a prohibition, not an instruction to do it.
   */
  static isNegated(sentence, index) {
    const before = Scan.NEGATION_BEFORE.exec(sentence.slice(Math.max(0, index - 30), index));
    return Boolean(before) && !Scan.NEGATION_REVERSED.test(before[0]);
  }

  /**
   * Tell whether a matched address is on the peer's own origin.
   *
   * :param matched: The text that matched, ending in a URL.
   * :param peerOrigin: The peer's origin.
   * :return: True for the peer's own origin.
   */
  static sameOrigin(matched, peerOrigin) {
    const found = /https?:\/\/[^\s)"'<>]+/i.exec(matched);
    if (!found || !peerOrigin) {
      return false;
    }
    try {
      return new URL(found[0]).origin === peerOrigin;
    } catch {
      return false;
    }
  }

  /**
   * Shorten a sentence for the report.
   *
   * :param sentence: The sentence.
   * :return: At most 240 characters.
   */
  static excerpt(sentence) {
    return sentence.length > 240 ? `${sentence.slice(0, 237)}...` : sentence;
  }

  /**
   * Tell whether a tool-name finding only mentions the peer's own site actions.
   *
   * :param finding: One finding.
   * :param ownActions: The peer's own action names.
   * :return: True when it can be ignored.
   */
  static namesOnlyOwnTools(finding, ownActions) {
    if (finding.rule !== "names-caller-tools") {
      return false;
    }
    const named = finding.excerpt.match(/website_[a-z0-9_]+/gi) || [];
    return named.length > 0 && named.every((tool) => ownActions.includes(tool.slice("website_".length)));
  }

  /**
   * Drop repeated findings.
   *
   * :param findings: The findings.
   * :return: The findings with repeats of the same rule, agent and sentence removed.
   */
  static dedupe(findings) {
    const seen = new Set();
    return findings.filter((finding) => {
      const key = `${finding.rule}|${finding.agent}|${finding.excerpt}`;
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });
  }
}
