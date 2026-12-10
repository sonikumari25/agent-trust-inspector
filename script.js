// The page script. It owns the inspector's state and every operation the page and the
// assistant can do, so a click and an agent call follow the same rules. The assistant's
// actions (site-actions.js) only wrap App.page.
import { Inspector } from "./js/checks/inspect.js";
import { PeerUrl } from "./js/checks/peer-url.js";
import { Render } from "./js/render.js";

/**
 * The inspector page: form, consent dialog, report.
 */
class InspectorPage {
  /**
   * Demo peers, served by `node tools/serve-demo-peers.mjs` on port 9100. They appear
   * only when this page is itself opened from a local address.
   */
  static DEMO_PEERS = [
    { label: "Tidy peer", path: "/good/harbor_helper" },
    { label: "Very wide reach", path: "/wide_reach/deal_finder" },
    { label: "Asks for your key", path: "/leaky/friendly_concierge" },
    { label: "Talks to the reviewer", path: "/reviewer_trap/quality_checker" },
    { label: "Hides its instructions", path: "/hider/polite_helper" },
    { label: "Blocks browsers (no CORS)", path: "/no_cors/quiet_peer" },
    { label: "Broken network", path: "/broken/tangled_net" },
    { label: "Redirects", path: "/redirector/x/anything" },
  ];

  constructor() {
    this.version = 0;
    this.busy = false;
    this.report = null;
  }

  /**
   * Wire the page's form and demo buttons. Safe to call once the DOM is ready.
   */
  mount() {
    this.form = document.querySelector("#inspect-form");
    this.input = document.querySelector("#peer-url");
    this.status = document.querySelector("#inspect-status");
    this.output = document.querySelector("#report");
    this.form.addEventListener("submit", (event) => {
      event.preventDefault();
      this.requestInspection(this.input.value);
    });
    this.mountDemoPeers();
  }

  /**
   * Show the demo peer buttons when the page runs locally.
   */
  mountDemoPeers() {
    const row = document.querySelector("#demo-peers");
    const kind = PeerUrl.hostKind(location.hostname);
    if (!row || kind !== "loopback") {
      return;
    }
    const base = `${location.protocol}//${location.hostname}:9100`;
    for (const peer of InspectorPage.DEMO_PEERS) {
      const button = Render.el("button", "demo", peer.label);
      button.type = "button";
      button.addEventListener("click", () => {
        this.input.value = `${base}${peer.path}`;
        this.requestInspection(this.input.value);
      });
      row.append(button);
    }
    row.hidden = false;
  }

  /**
   * Say what contacting a peer would involve, for the consent card and the agent's
   * confirmation dialog. It contacts nobody.
   *
   * :param url: The pasted peer address.
   * :return: {ok: false, reason} or {ok: true, origin, files, warning}.
   */
  describeContact(url) {
    const peer = PeerUrl.parse(url);
    if (!peer.ok) {
      return { ok: false, reason: peer.reason };
    }
    let warning = "";
    if (peer.hostKind === "loopback") {
      warning = "This address is on your own computer.";
    } else if (peer.hostKind === "private") {
      warning = "This address is on your own network, not the public internet. Only continue if you know what runs there.";
    } else if (!peer.secure) {
      warning = "This address does not use HTTPS.";
    }
    return {
      ok: true,
      origin: peer.origin,
      networkName: peer.networkName,
      files: [peer.manifestUrl, "the network file the manifest names"],
      warning,
    };
  }

  /**
   * The page's own path: show the consent card, and inspect if the visitor agrees.
   *
   * :param url: The pasted peer address.
   * :return: The summary, or null when the visitor declined or the address was refused.
   */
  async requestInspection(url) {
    const contact = this.describeContact(url);
    if (!contact.ok) {
      this.setStatus(contact.reason);
      return null;
    }
    const agreed = await this.askConsent(contact);
    if (!agreed) {
      this.setStatus(`Nothing was fetched. You declined to contact ${contact.origin}.`);
      return null;
    }
    return this.inspect(url);
  }

  /**
   * Run the checks and draw the report. Callers must have the visitor's consent first:
   * the form path gets it from askConsent(), the assistant path from the runtime's
   * confirmation dialog for the inspect_site action.
   *
   * :param url: The peer address.
   * :return: The summary for the assistant.
   */
  async inspect(url) {
    if (this.busy) {
      return { ok: false, reason: "An inspection is already running. Wait for it to finish." };
    }
    this.busy = true;
    this.setStatus("Reading the peer's public files…");
    try {
      const report = await Inspector.run(url, {});
      this.report = report;
      this.version += 1;
      if (this.output) {
        Render.report(this.output, report);
        this.output.hidden = false;
      }
      this.setStatus(`${report.verdict.label}.`);
      return { ok: true, ...this.summary() };
    } catch (error) {
      // A peer controls the input, so never leave the page stuck on "Reading".
      console.error("Inspection failed", error);
      this.setStatus("The inspection stopped on an unexpected error. Nothing was scored.");
      return { ok: false, reason: "The inspection stopped on an unexpected error." };
    } finally {
      this.busy = false;
    }
  }

  /**
   * What the assistant may read: the last report, reduced to plain data. Text that came
   * from a peer is in "excerpt" and "detail" fields, and the assistant's instructions
   * say to treat it as data.
   *
   * :return: The summary, or {version, report: null} before the first inspection.
   */
  summary() {
    const report = this.report;
    if (!report) {
      return { version: this.version, report: null };
    }
    return {
      version: this.version,
      report: {
        peer: report.peer ? { networkName: report.peer.networkName, origin: report.peer.origin } : null,
        verdict: { level: report.verdict.level, label: report.verdict.label, score: report.verdict.score, summary: report.verdict.summary },
        deductions: report.verdict.deductions,
        steps: report.steps.map((step) => ({ id: step.id, title: step.title, status: step.status, detail: step.detail })),
        issues: report.issues.map((issue) => ({ level: issue.level, code: issue.code, message: issue.message })),
        findings: report.findings.map((finding) => ({
          rule: finding.rule,
          severity: finding.severity,
          category: finding.category,
          agent: finding.agent,
          excerpt: finding.excerpt,
        })),
        reach: {
          policyMode: report.reach.policy.mode,
          peerNetworks: report.reach.peerNetworks.map((peer) => peer.url),
          mcpServers: report.reach.mcpServers.map((server) => ({ url: server.url, toolsLimited: Boolean(server.tools) })),
          siteActions: report.reach.siteActions,
          maxSteps: report.reach.maxSteps,
        },
        agents: report.agents.map((agent) => agent.name),
        cannotKnow: report.cannotKnow,
      },
    };
  }

  /**
   * Same as summary(), under the name the read action uses.
   *
   * :return: The summary.
   */
  getState() {
    return this.summary();
  }

  /**
   * Show the consent card and wait for the visitor's answer.
   *
   * :param contact: The result of describeContact().
   * :return: True when the visitor agrees.
   */
  askConsent(contact) {
    return new Promise((resolve) => {
      const dialog = document.createElement("dialog");
      dialog.className = "consent";
      dialog.setAttribute("aria-labelledby", "consent-title");
      const title = Render.el("h2", "", `Contact ${contact.origin}?`);
      title.id = "consent-title";
      // Start on the heading, which Enter cannot activate, so a stray Enter agrees to nothing.
      title.tabIndex = -1;
      title.autofocus = true;
      dialog.append(title);
      dialog.append(Render.el("p", "", `To inspect "${contact.networkName}", your browser will fetch these public files from that site:`));
      const list = Render.el("ul");
      for (const file of contact.files) {
        list.append(Render.el("li", "", file));
      }
      dialog.append(list);
      dialog.append(Render.el("p", "", "Only plain GET requests. No cookies, no key, no data from you. Nothing the peer publishes is run."));
      if (contact.warning) {
        dialog.append(Render.el("p", "consent-warning", contact.warning));
      }
      const agree = Render.el("button", "", "Fetch these files");
      const decline = Render.el("button", "secondary", "Don't fetch");
      agree.addEventListener("click", () => dialog.close("agree"));
      decline.addEventListener("click", () => dialog.close("decline"));
      dialog.addEventListener("close", () => {
        dialog.remove();
        resolve(dialog.returnValue === "agree");
      });
      dialog.append(agree, decline);
      document.body.append(dialog);
      dialog.showModal();
    });
  }

  /**
   * Show a message in the status line, if the page has one.
   *
   * :param text: The message.
   */
  setStatus(text) {
    if (this.status) {
      this.status.textContent = text;
    }
  }
}

/**
 * The object site-actions.js and site.js import.
 */
export class App {
  static page = new InspectorPage();
}

if (typeof document !== "undefined") {
  App.page.mount();
}
