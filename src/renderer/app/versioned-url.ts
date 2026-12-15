const VERSION_PARAM = "rev";

export const withVersion = (url: string, version: number): string => {
  const parsed = new URL(url);
  parsed.searchParams.set(VERSION_PARAM, String(version));
  return parsed.toString();
};

export const createVersionedUrls = (): ((url: string) => string) => {
  const issued = { current: 0 };
  return (url) => {
    issued.current += 1;
    return withVersion(url, issued.current);
  };
};
