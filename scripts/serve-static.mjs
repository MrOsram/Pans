#!/usr/bin/env node
/** Tiny static server for previewing the exported site (`npm run build:static` first). */
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "out");
const port = Number(process.env.PORT || 3000);
const types = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg",
  ".woff2": "font/woff2", ".woff": "font/woff", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8",
};

if (!existsSync(root)) {
  console.error("out/ not found — run `npm run build:static` first.");
  process.exit(1);
}

const basePath = process.env.BASE_PATH || "/Pans";

createServer((req, res) => {
  let url = decodeURIComponent((req.url || "/").split("?")[0]);
  // GitHub Pages project sites are served from /<repo>/ — accept both forms locally.
  if (url === basePath) url = "/";
  else if (url.startsWith(`${basePath}/`)) url = url.slice(basePath.length);
  let file = join(root, normalize(url).replace(/^(\.\.[/\\])+/, ""));
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
  if (!existsSync(file) && existsSync(`${file}.html`)) file = `${file}.html`;
  if (!existsSync(file)) file = join(root, "404.html");
  if (!existsSync(file)) {
    res.writeHead(404).end("Not found");
    return;
  }
  res.writeHead(200, { "content-type": types[extname(file)] || "application/octet-stream" });
  createReadStream(file).pipe(res);
}).listen(port, "0.0.0.0", () => console.log(`static preview → http://0.0.0.0:${port}`));
