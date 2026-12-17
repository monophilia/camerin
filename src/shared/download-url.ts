import { IRODORI } from "../contract/types";

const allowedHosts: readonly string[] = IRODORI.allowedHosts;
const allowedHostSuffixes: readonly string[] = IRODORI.allowedHostSuffixes;

const isAllowedHost = (hostname: string): boolean =>
  allowedHosts.includes(hostname) || allowedHostSuffixes.some((suffix) => hostname.endsWith(suffix));

export const checkDownloadUrl = (url: string): boolean => {
  if (!URL.canParse(url)) return false;
  const { protocol, username, password, port, hostname } = new URL(url);
  return protocol === "https:" && username === "" && password === "" && port === "" && isAllowedHost(hostname.toLowerCase());
};
