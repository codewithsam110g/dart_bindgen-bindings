import { createReadStream, statSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";

export interface StaticServerOptions {
  /** The directory to serve. Nothing outside it is reachable. */
  root: string;
  host?: string;
  /** 0 picks a free port. */
  port?: number;
  /**
   * The content type of a file with no extension, which is what an index file `api/packages/<name>` is. A
   * static host may well call it `application/octet-stream`; that is the default, so the trial is the hard case.
   */
  bareContentType?: string;
  /** Answer every request with a 302 to this base URL plus the path, the way a release download is redirected. */
  redirectTo?: string;
  /** Called with each request line and the status given, for the trial's output. */
  onRequest?: (line: string) => void;
}

export interface RunningServer {
  server: Server;
  url: string;
  close(): Promise<void>;
}

const TYPES: Record<string, string> = {
  ".json": "application/json",
  ".gz": "application/gzip",
  ".html": "text/html; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  // The runtime page (BND3-3) serves the real library's builds: Chrome loads an ES module only from a
  // JavaScript MIME type, and a library's AMD tree fetches its modules, workers and assets the same way.
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".cjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".map": "application/json",
  ".wasm": "application/wasm",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
};

/** A read-only static file server: GET and HEAD, no directory listings, no path outside the root. */
export function startStaticServer(options: StaticServerOptions): Promise<RunningServer> {
  const host = options.host ?? "127.0.0.1";
  const root = resolve(options.root);
  const server = createServer((request, response) => {
    const finish = (status: number, headers: Record<string, string> = {}, body?: NodeJS.ReadableStream, size?: number): void => {
      options.onRequest?.(`${request.method} ${request.url} -> ${status}`);
      response.writeHead(status, { ...headers, ...(size !== undefined ? { "content-length": String(size) } : {}) });
      if (body && request.method !== "HEAD") body.pipe(response);
      else response.end();
    };
    if (request.method !== "GET" && request.method !== "HEAD") return finish(405, { allow: "GET, HEAD" });
    let path: string;
    try {
      path = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname);
    } catch {
      return finish(400);
    }
    if (options.redirectTo) return finish(302, { location: `${options.redirectTo.replace(/\/+$/, "")}${path}` });
    const target = normalize(join(root, path));
    if (target !== root && !target.startsWith(root + sep)) return finish(403);
    let stat;
    try {
      stat = statSync(target);
    } catch {
      return finish(404);
    }
    if (!stat.isFile()) return finish(404);
    const extension = extname(target);
    const type = extension === "" ? (options.bareContentType ?? "application/octet-stream") : (TYPES[extension] ?? "application/octet-stream");
    finish(200, { "content-type": type }, createReadStream(target), stat.size);
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 0, host, () => {
      const address = server.address();
      if (typeof address !== "object" || address === null) return reject(new Error("no address"));
      resolve({
        server,
        url: `http://${host}:${address.port}`,
        close: () => new Promise<void>((done) => server.close(() => done())),
      });
    });
  });
}
