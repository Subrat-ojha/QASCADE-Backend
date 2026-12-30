import { readFileSync } from "node:fs";
import { createServer } from "node:http";

export function storefront() {
  const html = readFileSync("scripts/qa-benchmark.html");
  return createServer((request, response) => {
    if (request.method !== "GET" || request.url !== "/") {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; form-action 'none'; frame-ancestors 'none'",
    }).end(html);
  });
}
