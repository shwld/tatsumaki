import http from "node:http";
import https from "node:https";
import { pipeline } from "node:stream";

/** Plain HTTP on loopback for tm, in front of the dev Worker's self-signed TLS. */
const [listenPort, targetPort] = process.argv.slice(2).map(Number);

http
  .createServer((request, response) => {
    const upstream = https.request(
      {
        host: "127.0.0.1",
        port: targetPort,
        method: request.method,
        path: request.url,
        headers: request.headers,
        // Only ever the local dev server's own certificate.
        rejectUnauthorized: false,
      },
      (answer) => {
        response.writeHead(answer.statusCode ?? 502, answer.rawHeaders);
        pipeline(answer, response, () => {});
      },
    );
    upstream.on("error", () => {
      if (!response.headersSent) response.writeHead(502);
      response.end();
    });
    request.pipe(upstream);
  })
  .listen(listenPort, "127.0.0.1");
