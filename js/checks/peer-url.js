// Turns the text a visitor pastes into a peer address the way the spec reads one.
// Spec section 3.2: a peer network is an http(s) URL whose last path part is the
// network name, and the site base is everything before it. The manifest lives at
// <site base>/agent-manifest.json.

/**
 * Parses and classifies peer network URLs. Pure functions, no network access.
 */
export class PeerUrl {
  /**
   * Parse a pasted peer network URL.
   *
   * :param input: The text the visitor pasted.
   * :return: {ok: true, ...parts} or {ok: false, reason}. Parts: url, origin, host,
   *   siteBase, networkName, manifestUrl, secure, hostKind.
   */
  static parse(input) {
    const text = String(input ?? "").trim();
    if (!text) {
      return { ok: false, reason: "Paste the address of a peer's agent network." };
    }
    let url;
    try {
      url = new URL(text);
    } catch {
      return { ok: false, reason: "That is not a web address. Use a full address such as https://peer.example/agents/transit." };
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      return { ok: false, reason: "Only http and https addresses can be inspected." };
    }
    if (url.username || url.password) {
      return { ok: false, reason: "Addresses with a user name or password are refused." };
    }
    url.hash = "";
    url.search = "";
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts.length === 0) {
      return {
        ok: false,
        reason: "The address must end with the network name, such as https://peer.example/agents/transit. The folder that holds agent-manifest.json comes before it.",
      };
    }
    // A stray "%" makes decodeURIComponent throw, so turn that into a normal refusal.
    let networkName;
    try {
      networkName = decodeURIComponent(parts[parts.length - 1]);
    } catch {
      return { ok: false, reason: "The network name has a broken % code in it. Check the address." };
    }
    const baseUrl = new URL(url.href);
    baseUrl.pathname = `/${parts.slice(0, -1).map((part) => `${part}/`).join("")}`;
    const hostKind = PeerUrl.hostKind(url.hostname);
    return {
      ok: true,
      url: url.href,
      origin: url.origin,
      host: url.host,
      siteBase: baseUrl.href,
      networkName,
      manifestUrl: new URL("agent-manifest.json", baseUrl.href).href,
      // The spec asks for HTTPS except during local development on a loopback address.
      secure: url.protocol === "https:" || hostKind === "loopback",
      hostKind,
    };
  }

  /**
   * Say whether a host name is on the visitor's own machine or network.
   *
   * A page that fetches a peer's files makes the visitor's browser send the request, so
   * an address on the visitor's own network is worth a warning on the consent card.
   *
   * :param hostname: A URL hostname, with brackets for an IPv6 address.
   * :return: "loopback", "private" or "public".
   */
  static hostKind(hostname) {
    const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (host === "localhost" || host.endsWith(".localhost") || host === "::1" || /^127\./.test(host)) {
      return "loopback";
    }
    if (
      /^10\./.test(host)
      || /^192\.168\./.test(host)
      || /^172\.(1[6-9]|2\d|3[01])\./.test(host)
      || /^169\.254\./.test(host)
      || /^f[cd][0-9a-f]{2}:/.test(host)
      || /^fe80:/.test(host)
      || host.endsWith(".local")
      || host.endsWith(".internal")
      || !host.includes(".") && !host.includes(":")
    ) {
      return "private";
    }
    return "public";
  }

  /**
   * Resolve a manifest's network location against the site base.
   *
   * :param value: The manifest's hocon value, a relative path or an absolute URL.
   * :param siteBase: The peer's site base URL.
   * :return: The absolute http(s) URL, or null when it is not one.
   */
  static resolve(value, siteBase) {
    try {
      const url = new URL(String(value), siteBase);
      return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
    } catch {
      return null;
    }
  }
}
