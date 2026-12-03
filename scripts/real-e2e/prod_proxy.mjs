import http from "node:http";
import net from "node:net";
import fs from "node:fs";
import path from "node:path";

const DIST_DIR = process.env.DIST_DIR || path.resolve("frontend/dist");
const API_HOST = "127.0.0.1";
const API_PORT = Number(process.env.API_PORT || 18001);
const ENGINE_HOST = "127.0.0.1";
const ENGINE_PORT = Number(process.env.ENGINE_PORT || 18080);
const LISTEN_PORT = Number(process.env.LISTEN_PORT || 18090);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
};

const server = http.createServer((req, res) => {
  const url = req.url || "/";
  if (
    url.startsWith("/api/") ||
    url.startsWith("/healthz") ||
    url.startsWith("/readyz")
  ) {
    const proxyReq = http.request(
      {
        hostname: API_HOST,
        port: API_PORT,
        path: url,
        method: req.method,
        headers: { ...req.headers, host: `${API_HOST}:${API_PORT}` },
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
        proxyRes.pipe(res);
      },
    );
    proxyReq.on("error", (err) => {
      res.writeHead(502, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ detail: err.message }));
    });
    req.pipe(proxyReq);
    return;
  }

  const reqPath = url.split("?")[0];
  let filePath = path.join(DIST_DIR, reqPath === "/" ? "index.html" : reqPath);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST_DIR, "index.html");
  }
  const ext = path.extname(filePath);
  res.writeHead(200, {
    "Content-Type": MIME[ext] || "application/octet-stream",
  });
  fs.createReadStream(filePath).pipe(res);
});

server.on("upgrade", (req, socket, head) => {
  const url = req.url || "/";
  if (!url.startsWith("/ws")) {
    socket.destroy();
    return;
  }
  const upstream = net.connect(ENGINE_PORT, ENGINE_HOST, () => {
    const lines = [`${req.method} ${url} HTTP/1.1`];
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      const k = req.rawHeaders[i];
      const v = req.rawHeaders[i + 1];
      if (k.toLowerCase() === "host") {
        lines.push(`Host: ${ENGINE_HOST}:${ENGINE_PORT}`);
      } else {
        lines.push(`${k}: ${v}`);
      }
    }
    lines.push("", "");
    upstream.write(lines.join("\r\n"));
    if (head.length > 0) upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });
  upstream.on("error", () => socket.destroy());
  socket.on("error", () => upstream.destroy());
});

server.listen(LISTEN_PORT, "127.0.0.1", () => {
  console.log(`PROD_PROXY_READY http://127.0.0.1:${LISTEN_PORT}`);
});
