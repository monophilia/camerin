import { FIXED_LINES, TTS_ENGINE_IDS } from "../../contract/types";
import type { Json, VoiceManifest, VoiceManifestEntry } from "../../contract/types";
import { isFiniteNumber, isText, listOf, literal, oneOf, shape } from "./primitives";

type ListedVoiceEntry = Omit<VoiceManifestEntry, "lineId"> & { readonly lineId: string };

type ListedVoiceManifest = Omit<VoiceManifest, "entries"> & { readonly entries: readonly ListedVoiceEntry[] };

const isListedVoiceManifest = shape<ListedVoiceManifest>({
  version: literal(1),
  engine: oneOf(TTS_ENGINE_IDS),
  entries: listOf(
    shape<ListedVoiceEntry>({ lineId: isText, textSha256: isText, speakerStyleId: isFiniteNumber, file: isText }),
  ),
});

const isFixedLineEntry = (entry: ListedVoiceEntry): entry is VoiceManifestEntry => Object.hasOwn(FIXED_LINES, entry.lineId);

export const parseVoiceManifest = (value: Json): VoiceManifest | null =>
  isListedVoiceManifest(value)
    ? { version: value.version, engine: value.engine, entries: value.entries.filter(isFixedLineEntry) }
    : null;
