export const hasSumsLine = (sums: string, sha256: string, asset: string): boolean => sums.split("\n").includes(`${sha256}  ${asset}`);
