import { stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { app, net, protocol } from "electron";
import { APP_PROTOCOL, CONTENT_SECURITY_POLICY } from "../../contract/types";
import type { Result } from "../../contract/types";

export type AppRoots = { readonly renderer: string; readonly assets: string };

type Mount = { readonly root: string; readonly rest: string };

const NOT_FOUND: Result<never, "protocol-not-found"> = { ok: false, code: "protocol-not-found" };

const mountOf = (pathname: string, roots: AppRoots): Mount | null => {
  if (pathname.startsWith(APP_PROTOCOL.rendererPrefix)) {
    return { root: roots.renderer, rest: pathname.slice(APP_PROTOCOL.rendererPrefix.length) };
  }
  if (pathname.startsWith(APP_PROTOCOL.assetsPrefix)) {
    return { root: roots.assets, rest: pathname.slice(APP_PROTOCOL.assetsPrefix.length) };
  }
  return null;
};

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

export const resolveAppPath = (url: string, roots: AppRoots): Result<string, "protocol-not-found"> => {
  const parsed = URL.canParse(url) ? new URL(url) : null;
  if (parsed === null || parsed.protocol !== `${APP_PROTOCOL.scheme}:` || parsed.host !== APP_PROTOCOL.host) return NOT_FOUND;
  const mount = mountOf(parsed.pathname, roots);
  if (mount === null) return NOT_FOUND;
  const relativePath = decode(mount.rest);
  if (relativePath === null || relativePath.includes("\0")) return NOT_FOUND;
  const target = resolve(mount.root, relativePath);
  return isInside(mount.root, target) ? { ok: true, value: target } : NOT_FOUND;
};

const withSecurityPolicy = (response: Response): Response => {
  const headers = new Headers(response.headers);
  headers.set("Content-Security-Policy", CONTENT_SECURITY_POLICY);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
};

const notFound = (): Response => withSecurityPolicy(new Response(null, { status: 404 }));

const isFile = (path: string): Promise<boolean> =>
  stat(path).then(
    (info) => info.isFile(),
    () => false,
  );

const serve = async (url: string, roots: AppRoots): Promise<Response> => {
  const resolved = resolveAppPath(url, roots);
  if (!resolved.ok || !(await isFile(resolved.value))) return notFound();
  return net.fetch(pathToFileURL(resolved.value).toString()).then(withSecurityPolicy, notFound);
};

export const registerAppProtocol = (roots: AppRoots): void => {
  protocol.registerSchemesAsPrivileged([
    { scheme: APP_PROTOCOL.scheme, privileges: { standard: true, secure: true, supportFetchAPI: true } },
  ]);
  void app.whenReady().then(() => {
    protocol.handle(APP_PROTOCOL.scheme, (request) => serve(request.url, roots));
  });
};
