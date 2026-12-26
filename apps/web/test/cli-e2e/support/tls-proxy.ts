import { readFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { pipeline } from "node:stream";

/** Plain HTTP on loopback for tm, in front of the dev Worker's self-signed TLS. */
const [listenArg, targetArg, certPath] = process.argv.slice(2);
const listenPort = Number(listenArg);
const targetPort = Number(targetArg);
const ca = readFileSync(certPath);

http
  .createServer((request, response) => {
    const upstream = https.request(
      {
        host: "127.0.0.1",
        port: targetPort,
        method: request.method,
        path: request.url,
        headers: request.headers,
        // Trusts only the certificate this run made for the dev server.
        ca,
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
