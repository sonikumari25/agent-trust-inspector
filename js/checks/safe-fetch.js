// The only place the inspector talks to a peer. One GET at a time, no cookies, no
// referrer, a time limit and a size limit. Redirects are not followed: a redirect to
// another origin is a new destination that the visitor has not agreed to (spec
// section 5), so the inspector stops and says so instead.

/**
 * Fetches one public JSON file from a peer and says why it failed, if it did.
 */
export class SafeFetch {
  static TIMEOUT_MS = 8000;
  static MAX_BYTES = 512 * 1024;

  /**
   * Get one JSON file.
   *
   * A browser hides why a cross-origin request failed. A missing CORS header, a site that
   * is down and a blocked address all look the same, so they share one kind,
   * "blocked_or_unreachable". Tests run in Node, where CORS is not enforced, so they pass
   * checkCorsHeader to read the header the way a browser would have applied it.
   *
   * :param fetchFn: A fetch function. Pass the browser's fetch, or a stand-in for tests.
   * :param url: The absolute URL to get.
   * :param options: {checkCorsHeader, callerOrigin, parse}. parse turns the text into
   *   data and defaults to JSON.parse.
   * :return: {ok: true, json, status, bytes} or {ok: false, kind, status?, location?, message}.
   */
  static async getJson(fetchFn, url, options = {}) {
    const controller = new AbortController();
    const timer = setTimeout(controller.abort.bind(controller), SafeFetch.TIMEOUT_MS);
    try {
      const response = await fetchFn(url, {
        method: "GET",
        credentials: "omit",
        cache: "no-store",
        redirect: "manual",
        referrerPolicy: "no-referrer",
        headers: { accept: "application/json" },
        signal: controller.signal,
      });
      if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
        const location = response.headers && response.headers.get ? response.headers.get("location") : null;
        return {
          ok: false,
          kind: "redirect",
          status: response.status,
          location,
          message: "The address redirects. A redirect may lead to another origin that you have not agreed to contact, so the inspector did not follow it. Try the address it redirects to.",
        };
      }
      if (options.checkCorsHeader) {
        const allowed = response.headers.get("access-control-allow-origin");
        if (allowed !== "*" && allowed !== options.callerOrigin) {
          return {
            ok: false,
            kind: "blocked_or_unreachable",
            status: response.status,
            message: "The file loaded, but the response has no Access-Control-Allow-Origin header that lets this site read it. A browser would block it.",
          };
        }
      }
      if (!response.ok) {
        return { ok: false, kind: "http_status", status: response.status, message: `The site answered HTTP ${response.status}.` };
      }
      const body = await SafeFetch.readText(response);
      if (body === null) {
        return { ok: false, kind: "too_large", status: response.status, message: `The file is larger than ${SafeFetch.MAX_BYTES / 1024} KB, so it was not read.` };
      }
      try {
        const parse = options.parse || JSON.parse;
        return { ok: true, json: parse(body.text), status: response.status, bytes: body.bytes };
      } catch {
        return { ok: false, kind: "not_json", status: response.status, message: "The file is not valid JSON or HOCON." };
      }
    } catch (error) {
      // The connection can also time out or drop while the body is still arriving.
      return SafeFetch.failure(error);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Read a response body piece by piece and stop as soon as it passes the size cap, so a
   * huge or endless file is never downloaded in full.
   *
   * :param response: The fetch response.
   * :return: {text, bytes}, or null when the file is larger than MAX_BYTES.
   */
  static async readText(response) {
    if (Number(response.headers.get("content-length")) > SafeFetch.MAX_BYTES) {
      return null;
    }
    if (!response.body) {
      return { text: "", bytes: 0 };
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = "";
    let bytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        return { text: text + decoder.decode(), bytes };
      }
      bytes += value.byteLength;
      if (bytes > SafeFetch.MAX_BYTES) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
  }

  /**
   * Describe a request that never produced a readable answer.
   *
   * :param error: What fetch or the body reader threw.
   * :return: The failed result.
   */
  static failure(error) {
    if (error && error.name === "AbortError") {
      return { ok: false, kind: "timeout", message: `No answer within ${SafeFetch.TIMEOUT_MS / 1000} seconds.` };
    }
    return {
      ok: false,
      kind: "blocked_or_unreachable",
      message: "The browser could not load it. The site may be down, or it does not allow other sites to read this file (CORS). A browser cannot tell these apart, and a site that blocks us would block any agent site in a browser too.",
    };
  }
}
