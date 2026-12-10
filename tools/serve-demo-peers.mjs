// Serves demo-peers/ on a local port so the inspector can fetch them from another
// origin, the way it fetches a real peer. The peer called "no_cors" is served without
// the CORS header on purpose, and "redirector" answers every request with a redirect.
//
//   node tools/serve-demo-peers.mjs [port]      (default 9100)
//
// Peer addresses look like http://127.0.0.1:9100/good/harbor_helper
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "demo-peers");

/**
 * Serve one request from demo-peers/.
 *
 * :param request: The incoming request.
 * :param response: The response to write.
 */
async function handle(request, response) {
  const url = new URL(request.url, `http://${request.headers.host}`);
  const parts = url.pathname.split("/").filter(Boolean);
  const headers = { "content-type": "application/json", "cache-control": "no-store" };
  if (parts[0] !== "no_cors") {
    headers["access-control-allow-origin"] = "*";
  }
  if (parts[0] === "redirector") {
    response.writeHead(302, { ...headers, location: "https://elsewhere.example/agents/anything" });
    response.end();
    return;
  }
  const file = normalize(join(root, ...parts));
  if (!file.startsWith(root) || parts.length < 2) {
    response.writeHead(404, headers);
    response.end('{"error":"not found"}');
    return;
  }
  try {
    response.writeHead(200, headers);
    response.end(await readFile(file));
  } catch {
    response.writeHead(404, headers);
    response.end('{"error":"not found"}');
  }
}

/**
 * Create the demo server without starting it, so tests can start it on any free port.
 *
 * :return: A Node http server.
 */
export function createDemoServer() {
  return createServer(handle);
}

// Start listening only when this file is run directly.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.argv[2] || 9100);
  createDemoServer().listen(port, "127.0.0.1", () => {
    console.log(`Demo peers on http://127.0.0.1:${port}/  (try /good/harbor_helper)`);
  });
}
