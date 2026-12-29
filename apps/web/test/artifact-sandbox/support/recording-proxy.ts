import http from "node:http";
import { pipeline } from "node:stream";
import {
  canaryAnswer,
  CANARY_PATH,
  RECORDED_PATH,
  type RecordedRequest,
} from "./canary";

/**
 * Sits in front of the dev Worker and notes what really arrives on the wire.
 * The browser adds Sec-Fetch-* itself and Playwright cannot show it in every
 * engine, and some requests (Firefox's service worker script) never pass
 * Playwright's routes.
 */
const [listenPort, targetPort] = process.argv.slice(2).map(Number);
const recorded: RecordedRequest[] = [];

const server = http.createServer((request, response) => {
  const path = request.url ?? "/";
  if (path === RECORDED_PATH) {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify(recorded));
    return;
  }
  if (path.startsWith(CANARY_PATH)) {
    recorded.push({ path, headers: request.headers });
    const answer = canaryAnswer(new URL(path, "http://canary").pathname);
    response.writeHead(200, {
      "content-type": answer.contentType,
      "access-control-allow-origin": "*",
    });
    response.end(answer.body);
    return;
  }
  if (path.startsWith("/artifact-content/")) {
    recorded.push({ path, headers: request.headers });
  }
  const upstream = http.request(
    {
      host: "127.0.0.1",
      port: targetPort,
      method: request.method,
      path,
      headers: request.headers,
    },
    (answer) => {
      // The browser may have dropped the request already. Bun's pipeline then
      // throws instead of calling back, which would take the proxy down.
      if (response.destroyed) {
        answer.destroy();
        return;
      }
      response.writeHead(answer.statusCode ?? 502, answer.rawHeaders);
      pipeline(answer, response, () => {});
    },
  );
  upstream.on("error", () => {
    if (!response.headersSent) response.writeHead(502);
    response.end();
  });
  request.pipe(upstream);
});

// The tests need no WebSocket from the Worker; an attempt is still recorded.
server.on("upgrade", (request, socket) => {
  recorded.push({ path: request.url ?? "/", headers: request.headers });
  socket.destroy();
});

server.listen(listenPort, "127.0.0.1");
