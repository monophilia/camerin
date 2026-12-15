import type { Result } from "../../contract/types";

type Chunk = Uint8Array<ArrayBuffer>;

const collect = async (
  reader: ReadableStreamDefaultReader<Chunk>,
  maxBytes: number,
  chunks: Chunk[],
  size: number,
): Promise<Result<Chunk[], "feed-too-large">> => {
  const { done, value } = await reader.read();
  if (done) return { ok: true, value: chunks };
  const total = size + value.byteLength;
  if (total > maxBytes) {
    await reader.cancel();
    return { ok: false, code: "feed-too-large" };
  }
  chunks.push(value);
  return collect(reader, maxBytes, chunks, total);
};

export const readBoundedText = async (response: Response, maxBytes: number): Promise<Result<string, "feed-too-large">> => {
  if (response.body === null) return { ok: true, value: "" };
  const chunks = await collect(response.body.getReader(), maxBytes, [], 0);
  return chunks.ok ? { ok: true, value: await new Blob(chunks.value).text() } : chunks;
};
