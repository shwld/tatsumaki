/**
 * Starts what the tests run against: the real Worker with a fresh local D1, and
 * nothing remote. The Worker's OAuthProvider path requires HTTPS, while tm and
 * the browser accept plain HTTP on loopback, so a local proxy sits in front.
 */
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import path from "node:path";
import { pipeline } from "node:stream";

const listenPort = Number(process.argv[2]);
const web = path.resolve(import.meta.dirname, "../web");
const state = "test-results/e2e-state";
// A throwaway certificate, made for each run, that the proxy trusts.
const cert = `${state}/tls.crt`;
const key = `${state}/tls.key`;

const run = (command: string, args: string[]) =>
  execFileSync(command, args, { cwd: web, stdio: "inherit" });

const freePort = () =>
  new Promise<number>((resolve) => {
    const server = net.createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address() as net.AddressInfo;
      server.close(() => resolve(port));
    });
  });

run("bun", ["--bun", "vite", "build"]);
rmSync(path.join(web, state), { recursive: true, force: true });
mkdirSync(path.join(web, state), { recursive: true });
run("openssl", [
  ..."req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=127.0.0.1".split(" "),
  "-addext",
  "subjectAltName=IP:127.0.0.1",
  "-keyout",
  key,
  "-out",
  cert,
]);
const local = ["-c", "wrangler.dev.toml", "--persist-to", state];
run("bunx", [
  "wrangler",
  "d1",
  "migrations",
  "apply",
  "DB",
  "--local",
  ...local,
]);

const workerPort = await freePort();
const worker = spawn(
  "bunx",
  [
    "wrangler",
    "dev",
    ...local,
    "--ip",
    "127.0.0.1",
    "--port",
    String(workerPort),
    "--local-protocol",
    "https",
    "--https-key-path",
    key,
    "--https-cert-path",
    cert,
    // An empty DEV_AUTH_EMAIL turns on the OAuthProvider path that tm uses.
    "--var",
    "DEV_AUTH_EMAIL:",
  ],
  { cwd: web, stdio: "inherit" },
);
worker.on("exit", (code) => process.exit(code ?? 1));
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => worker.kill(signal));
}

const ca = readFileSync(path.join(web, cert));
http
  .createServer((request, response) => {
    const upstream = https.request(
      {
        host: "127.0.0.1",
        port: workerPort,
        method: request.method,
        path: request.url,
        headers: request.headers,
        ca,
      },
      (answer) => {
        // The Worker sees an HTTPS request and names that origin in headers
        // such as the CSP's script-src; the browser is on HTTP.
        const origin = `//${request.headers.host}`;
        response.writeHead(
          answer.statusCode ?? 502,
          answer.rawHeaders.map((value) =>
            value.replaceAll(`https:${origin}`, `http:${origin}`),
          ),
        );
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
