import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join, resolve, sep } from "node:path";
import { onTestFinished } from "vitest";

const FIXTURE_ROOT = resolve(join(import.meta.dirname, "..", "fixtures"));

export const startFixtureServer = async (): Promise<string> => {
  const server = createServer(async (req, res) => {
    const target = resolve(FIXTURE_ROOT, `.${decodeURIComponent(new URL(req.url ?? "/", "http://127.0.0.1").pathname)}`);
    const body = target.startsWith(FIXTURE_ROOT + sep) ? await readFile(target).catch(() => null) : null;
    res.writeHead(body === null ? 404 : 200, { "content-type": "application/octet-stream" });
    res.end(body ?? "not found");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("テスト用アセットの配信の待ち受けに失敗");
  onTestFinished(() => {
    server.closeAllConnections();
    return new Promise<void>((done) => server.close(() => done()));
  });
  return `http://127.0.0.1:${address.port}`;
};
