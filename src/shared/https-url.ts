export const isHttpsUrl = (url: string): boolean => URL.canParse(url) && new URL(url).protocol === "https:";
