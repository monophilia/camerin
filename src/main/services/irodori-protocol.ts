import { IRODORI } from "../../contract/types";
import type { IrodoriLaunch, IrodoriWorkerMessage, Json } from "../../contract/types";
import { isFiniteNumber, isText, literal, shape } from "../../shared/guards/primitives";

export type SynthesisState =
  | { readonly state: "pending"; readonly accept: (message: IrodoriWorkerMessage) => SynthesisState }
  | { readonly state: "done"; readonly wav: Uint8Array }
  | { readonly state: "failed"; readonly code: "tts-worker-failed" };

type Row = { readonly type: string };
type ReadyRow = { readonly type: "ready"; readonly protocol: number; readonly model: { readonly sample_rate: number } };
type FatalRow = { readonly type: "fatal"; readonly error: { readonly code: string } };
type ChunkRow = { readonly type: "chunk"; readonly id: string; readonly seq: number; readonly pcm: string };
type ProgressRow = { readonly type: "progress"; readonly id: string };
type EndRow = { readonly type: "end"; readonly id: string; readonly samples: number };
type ErrorRow = { readonly type: "error"; readonly id: string; readonly error: { readonly code: string } };

const isRow = shape<Row>({ type: isText });
const isReadyRow = shape<ReadyRow>({
  type: literal("ready"),
  protocol: isFiniteNumber,
  model: shape<ReadyRow["model"]>({ sample_rate: isFiniteNumber }),
});
const isFatalRow = shape<FatalRow>({ type: literal("fatal"), error: shape<FatalRow["error"]>({ code: isText }) });
const isChunkRow = shape<ChunkRow>({ type: literal("chunk"), id: isText, seq: isFiniteNumber, pcm: isText });
const isProgressRow = shape<ProgressRow>({ type: literal("progress"), id: isText });
const isEndRow = shape<EndRow>({ type: literal("end"), id: isText, samples: isFiniteNumber });
const isErrorRow = shape<ErrorRow>({
  type: literal("error"),
  id: isText,
  error: shape<ErrorRow["error"]>({ code: isText }),
});

const readJson = (line: string): Json | null => {
  try {
    const parsed: Json = JSON.parse(line);
    return parsed;
  } catch {
    return null;
  }
};

const decodeBase64 = (encoded: string): Uint8Array | null => {
  try {
    return Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
  } catch {
    return null;
  }
};

const readChunk = (row: ChunkRow): IrodoriWorkerMessage | null => {
  const pcm = decodeBase64(row.pcm);
  return pcm === null ? null : { type: "chunk", id: row.id, seq: row.seq, pcm };
};

const readMessage = (row: Row): IrodoriWorkerMessage | null => {
  switch (row.type) {
    case "ready":
      return isReadyRow(row)
        ? { type: "ready", protocol: row.protocol, sampleRate: row.model.sample_rate }
        : null;
    case "fatal":
      return isFatalRow(row) ? { type: "fatal", code: row.error.code } : null;
    case "chunk":
      return isChunkRow(row) ? readChunk(row) : null;
    case "progress":
      return isProgressRow(row) ? { type: "progress", id: row.id } : null;
    case "end":
      return isEndRow(row) ? { type: "end", id: row.id, samples: row.samples } : null;
    case "error":
      return isErrorRow(row) ? { type: "error", id: row.id, code: row.error.code } : null;
    default:
      return { type: "other" };
  }
};

export const parseWorkerLine = (line: string): IrodoriWorkerMessage | null => {
  const value = readJson(line);
  return isRow(value) ? readMessage(value) : null;
};

export const workerArgs = (launch: IrodoriLaunch): readonly string[] => [
  "worker",
  launch.modelPath,
  ...(launch.voiceFilePath === "" ? [] : ["--add-voice", `${IRODORI.voiceName}=${launch.voiceFilePath}`]),
];

export const synthesizeLine = (id: string, text: string, speakerStyleId: number): string =>
  JSON.stringify({
    type: "synthesize",
    id,
    text,
    voice: speakerStyleId === IRODORI.styleCustom ? IRODORI.voiceName : IRODORI.voiceNone,
  });

const HEADER_BYTES = 44;
const CHANNELS = 1;
const BITS_PER_SAMPLE = 16;

const ascii = (label: string): Uint8Array => Uint8Array.from(label, (character) => character.charCodeAt(0));

export const wavFromPcm = (pcm: Uint8Array, sampleRate: number): Uint8Array => {
  const wav = new Uint8Array(HEADER_BYTES + pcm.length);
  const view = new DataView(wav.buffer);
  const blockAlign = CHANNELS * (BITS_PER_SAMPLE / 8);
  wav.set(ascii("RIFF"), 0);
  view.setUint32(4, HEADER_BYTES - 8 + pcm.length, true);
  wav.set(ascii("WAVE"), 8);
  wav.set(ascii("fmt "), 12);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, CHANNELS, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, BITS_PER_SAMPLE, true);
  wav.set(ascii("data"), 36);
  view.setUint32(40, pcm.length, true);
  wav.set(pcm, HEADER_BYTES);
  return wav;
};

type Part = { readonly offset: number; readonly pcm: Uint8Array };

type Progress = {
  readonly id: string;
  readonly maxPcmBytes: number;
  readonly nextSeq: number;
  readonly parts: readonly Part[];
  readonly total: number;
};

const FAILED: SynthesisState = { state: "failed", code: "tts-worker-failed" };

const joinPcm = (parts: readonly Part[], total: number): Uint8Array => {
  const joined = new Uint8Array(total);
  for (const part of parts) joined.set(part.pcm, part.offset);
  return joined;
};

const pending = (progress: Progress): SynthesisState => ({
  state: "pending",
  accept: (message) => step(progress, message),
});

const takeChunk = (progress: Progress, seq: number, pcm: Uint8Array): SynthesisState => {
  const total = progress.total + pcm.length;
  if (seq !== progress.nextSeq || total > progress.maxPcmBytes) return FAILED;
  return pending({
    ...progress,
    nextSeq: progress.nextSeq + 1,
    parts: [...progress.parts, { offset: progress.total, pcm }],
    total,
  });
};

const finish = (progress: Progress, samples: number): SynthesisState =>
  progress.total === 0 || samples * 2 !== progress.total
    ? FAILED
    : { state: "done", wav: wavFromPcm(joinPcm(progress.parts, progress.total), IRODORI.sampleRate) };

const step = (progress: Progress, message: IrodoriWorkerMessage): SynthesisState => {
  switch (message.type) {
    case "chunk":
      return message.id === progress.id ? takeChunk(progress, message.seq, message.pcm) : pending(progress);
    case "end":
      return message.id === progress.id ? finish(progress, message.samples) : pending(progress);
    case "error":
      return message.id === progress.id ? FAILED : pending(progress);
    case "ready":
    case "fatal":
    case "progress":
    case "other":
      return pending(progress);
  }
};

export const createSynthesis = (id: string, maxPcmBytes: number = IRODORI.maxPcmBytes): SynthesisState =>
  pending({ id, maxPcmBytes, nextSeq: 0, parts: [], total: 0 });
