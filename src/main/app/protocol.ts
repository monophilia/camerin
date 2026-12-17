import { realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { app, net, protocol } from "electron";
import { APP_PROTOCOL, CONTENT_SECURITY_POLICY, MODEL_NAME, MODEL_SOURCES } from "../../contract/types";
import type { Result } from "../../contract/types";

export type AppRoots = {
  readonly renderer: string;
  readonly assets: string;
  readonly builtinModels: string;
  readonly userModels: string;
};

export type AppTarget = { readonly root: string; readonly scope: string; readonly target: string };

const NOT_FOUND: Result<never, "protocol-not-found"> = { ok: false, code: "protocol-not-found" };

const MODEL_ID = new RegExp(MODEL_NAME.pattern);

const MODEL_FILE_EXTENSIONS: readonly string[] = [".json", ".png", ".jpg"];

const decode = (text: string): string | null => {
  try {
    return decodeURIComponent(text);
  } catch {
    return null;
  }
};

const isInside = (root: string, target: string): boolean => {
  const path = relative(root, target);
  return path !== "" && path.split(sep)[0] !== ".." && !isAbsolute(path);
};

const isPlainPart = (part: string): boolean => part !== "" && part !== "." && part !== "..";

const hasModelFileExtension = (path: string): boolean => {
  const dot = path.lastIndexOf(".");
  return dot >= 0 && MODEL_FILE_EXTENSIONS.includes(path.slice(dot));
};

const isModelFilePath = (path: string): boolean =>
  !path.includes("\0") && !path.includes("\\") && path.split("/").every(isPlainPart) && hasModelFileExtension(path);

const staticTarget = (root: string, rest: string): AppTarget | null => {
  const relativePath = decode(rest);
  if (relativePath === null || relativePath.includes("\0")) return null;
  const target = resolve(root, relativePath);
  return isInside(root, target) ? { root, scope: "", target } : null;
};

const modelTarget = (rest: string, roots: AppRoots): AppTarget | null => {
  const [sourceName, id, ...tail] = rest.split("/");
  const source = MODEL_SOURCES.find((candidate) => candidate === sourceName);
  if (source === undefined || id === undefined || !MODEL_ID.test(id)) return null;
  const path = decode(tail.join("/"));
  if (path === null || !isModelFilePath(path)) return null;
  const root = source === "builtin" ? roots.builtinModels : roots.userModels;
  return { root, scope: id, target: join(root, id, path) };
};

const mountOf = (pathname: string, roots: AppRoots): AppTarget | null => {
  if (pathname.startsWith(APP_PROTOCOL.rendererPrefix)) {
    return staticTarget(roots.renderer, pathname.slice(APP_PROTOCOL.rendererPrefix.length));
  }
  if (pathname.startsWith(APP_PROTOCOL.assetsPrefix)) {
    return staticTarget(roots.assets, pathname.slice(APP_PROTOCOL.assetsPrefix.length));
  }
  if (pathname.startsWith(APP_PROTOCOL.modelsPrefix)) {
    return modelTarget(pathname.slice(APP_PROTOCOL.modelsPrefix.length), roots);
  }
  return null;
};

export const resolveAppPath = (url: string, roots: AppRoots): Result<AppTarget, "protocol-not-found"> => {
  const parsed = URL.canParse(url) ? new URL(url) : null;
  if (parsed === null || parsed.protocol !== `${APP_PROTOCOL.scheme}:` || parsed.host !== APP_PROTOCOL.host) return NOT_FOUND;
  const mounted = mountOf(parsed.pathname, roots);
  return mounted === null ? NOT_FOUND : { ok: true, value: mounted };
};

const isFile = (path: string): Promise<boolean> =>
  stat(path).then(
    (info) => info.isFile(),
    () => false,
  );

const realPathOf = (path: string): Promise<string | null> => realpath(path).catch(() => null);

export const confineToRoot = async (root: string, scope: string, target: string): Promise<string | null> => {
  const [realRoot, real] = await Promise.all([realPathOf(root), realPathOf(target)]);
  if (realRoot === null || real === null) return null;
  const boundary = join(realRoot, scope) + sep;
  return real.startsWith(boundary) && (await isFile(real)) ? real : null;
};

const withSecurityPolicy = (response: Response): Response => {
  const headers = new Headers(response.headers);
  headers.set("Content-Security-Policy", CONTENT_SECURITY_POLICY);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
};

const notFound = (): Response => withSecurityPolicy(new Response(null, { status: 404 }));

const serve = async (url: string, roots: AppRoots): Promise<Response> => {
  const resolved = resolveAppPath(url, roots);
  if (!resolved.ok) return notFound();
  const real = await confineToRoot(resolved.value.root, resolved.value.scope, resolved.value.target);
  if (real === null) return notFound();
  return net.fetch(pathToFileURL(real).toString()).then(withSecurityPolicy, notFound);
};

export const registerAppProtocol = (roots: AppRoots): void => {
  protocol.registerSchemesAsPrivileged([
    { scheme: APP_PROTOCOL.scheme, privileges: { standard: true, secure: true, supportFetchAPI: true } },
  ]);
  void app.whenReady().then(() => {
    protocol.handle(APP_PROTOCOL.scheme, (request) => serve(request.url, roots));
  });
};
