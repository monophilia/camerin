import { Hono } from "hono";
import { RELAY } from "../../contract/types";

export type AssetFile = { readonly bytes: Uint8Array<ArrayBuffer>; readonly contentType: string };

export type AssetFilesPort = {
  model(source: string, id: string, rest: string): Promise<AssetFile | null>;
  background(rel: string): Promise<AssetFile | null>;
};

export type AssetsRouteDeps = { files: AssetFilesPort };

export const createAssetsRoute = (deps: AssetsRouteDeps): Hono => {
  const app = new Hono();

  app.get(`${RELAY.assetsPrefix}*`, async (c) => {
    const path = c.req.path;
    const file = path.startsWith(RELAY.modelsPrefix)
      ? await modelFile(deps.files, path.slice(RELAY.modelsPrefix.length))
      : await deps.files.background(path.slice(RELAY.assetsPrefix.length));
    return file === null ? c.body(null, 404) : c.body(file.bytes, 200, { "content-type": file.contentType });
  });

  return app;
};

const modelFile = (files: AssetFilesPort, rest: string) => {
  const [source = "", id = "", ...tail] = rest.split("/");
  return files.model(source, id, tail.join("/"));
};
