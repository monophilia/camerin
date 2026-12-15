import { FIELD_CHAR_LIMITS, POSTAL } from "../../contract/types";
import type { Json, PlaceCandidate, PostalFailure, PostalLookupPort, Result } from "../../contract/types";
import { isText, listOf, shape } from "../../shared/guards/primitives";
import { truncateTail } from "../../shared/lines";
import { normalizePostal } from "../../shared/postal";
import { LATITUDE_BOUNDS, LONGITUDE_BOUNDS, isWithinBounds } from "../../shared/settings-bounds";
import { readBoundedText } from "./bounded-body";

type Lookup = Result<readonly PlaceCandidate[], PostalFailure>;

type Location = {
  readonly city: string;
  readonly town: string;
  readonly x: string;
  readonly y: string;
  readonly prefecture: string;
};

type LocationBody = { readonly response: { readonly location: readonly Location[] } };

type ErrorBody = { readonly response: { readonly error: string } };

const isLocationBody = shape<LocationBody>({
  response: shape<LocationBody["response"]>({
    location: listOf(shape<Location>({ city: isText, town: isText, x: isText, y: isText, prefecture: isText })),
  }),
});

const isErrorBody = shape<ErrorBody>({ response: shape<ErrorBody["response"]>({ error: isText }) });

const DECIMAL = /^-?\d+(?:\.\d+)?$/;

const failure = (code: PostalFailure): Lookup => ({ ok: false, code });

const parseJson = (text: string): Json | null => {
  try {
    const parsed: Json = JSON.parse(text);
    return parsed;
  } catch {
    return null;
  }
};

const coordinateOf = (text: string): number => (DECIMAL.test(text) ? Number(text) : Number.NaN);

const labelOf = ({ city, town }: Location): string =>
  truncateTail(town === "" || town === POSTAL.omittedTown ? city : `${city}${town}`, FIELD_CHAR_LIMITS.cityLabel);

const candidateOf = (location: Location): readonly PlaceCandidate[] => {
  const latitude = coordinateOf(location.y);
  const longitude = coordinateOf(location.x);
  return isWithinBounds(latitude, LATITUDE_BOUNDS) && isWithinBounds(longitude, LONGITUDE_BOUNDS)
    ? [{ label: labelOf(location), prefecture: location.prefecture, latitude, longitude }]
    : [];
};

const firstOfEachPlace = (candidates: readonly PlaceCandidate[]): readonly PlaceCandidate[] =>
  candidates.filter(
    (candidate, index) =>
      candidates.findIndex(({ label, prefecture }) => label === candidate.label && prefecture === candidate.prefecture) === index,
  );

const lookupOf = (body: Json | null): Lookup => {
  if (isErrorBody(body)) return failure("postal-not-found");
  if (!isLocationBody(body)) return failure("postal-bad-response");
  if (body.response.location.length === 0) return failure("postal-not-found");
  const candidates = firstOfEachPlace(body.response.location.slice(0, POSTAL.maxCandidates).flatMap(candidateOf));
  return candidates.length === 0 ? failure("postal-bad-response") : { ok: true, value: candidates };
};

const search = async (deps: { fetch: typeof fetch }, postal: string): Promise<Lookup> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), POSTAL.timeoutMs);
  try {
    const query = new URLSearchParams({ method: POSTAL.method, postal }).toString();
    const response = await deps.fetch(`${POSTAL.endpoint}?${query}`, { signal: controller.signal, redirect: "error" });
    if (response.status !== 200) {
      await response.body?.cancel();
      return failure("postal-network");
    }
    const body = await readBoundedText(response, POSTAL.maxBytes);
    return body.ok ? lookupOf(parseJson(body.value)) : failure("postal-too-large");
  } catch {
    return failure(controller.signal.aborted ? "postal-timeout" : "postal-network");
  } finally {
    clearTimeout(timer);
  }
};

export const createPostalLookup = (deps: { fetch: typeof fetch }): PostalLookupPort => ({
  lookup: async (input) => {
    const postal = normalizePostal(input);
    return postal.ok ? search(deps, postal.value) : postal;
  },
});
