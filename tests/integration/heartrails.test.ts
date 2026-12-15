import { afterEach, describe, expect, it, vi } from "vitest";
import { FIELD_CHAR_LIMITS, POSTAL } from "../../src/contract/types";
import type { Json, PlaceCandidate, PostalFailure, Result } from "../../src/contract/types";
import { createPostalLookup } from "../../src/main/adapters/heartrails";

type Responder = (url: string, signal: AbortSignal | undefined) => Response | Promise<Response>;

type FetchCall = { readonly url: string; readonly init: RequestInit | undefined };

type Lookup = Result<readonly PlaceCandidate[], PostalFailure>;

const portOf = (respond: Responder) => {
  const calls: FetchCall[] = [];
  const stub: typeof fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, init });
    return respond(url, init?.signal ?? undefined);
  };
  return { port: createPostalLookup({ fetch: stub }), calls };
};

const unreachable: Responder = () => Promise.reject(new TypeError("fetch failed"));

const hangUntilAborted: Responder = (_url, signal) =>
  new Promise((_resolve, reject) => {
    signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
  });

const json = (body: Json, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const located = (...locations: readonly Json[]): Json => ({ response: { location: locations } });

const candidatesOf = (result: Lookup): readonly PlaceCandidate[] => {
  if (!result.ok) throw new Error(result.code);
  return result.value;
};

const CHIYODA = {
  city: "千代田区",
  city_kana: "ちよだく",
  town: "千代田",
  town_kana: "ちよだ",
  x: "139.753336",
  y: "35.684473",
  prefecture: "東京都",
  postal: "1000001",
} satisfies Json;

const KISOSAKI = {
  city: "桑名郡木曽岬町",
  city_kana: "くわなぐんきそさきちょう",
  town: "（その他）",
  town_kana: "(そのた)",
  x: "136.742309",
  y: "35.064676",
  prefecture: "三重県",
  postal: "4980000",
} satisfies Json;

const YATOMI = {
  city: "弥富市",
  city_kana: "やとみし",
  town: "（その他）",
  town_kana: "(そのた)",
  x: "136.75498",
  y: "35.087056",
  prefecture: "愛知県",
  postal: "4980000",
} satisfies Json;

const SAPPORO = {
  city: "札幌市中央区",
  city_kana: "さっぽろしちゅうおうく",
  town: "（その他）",
  town_kana: "(そのた)",
  x: "141.295753",
  y: "43.041916",
  prefecture: "北海道",
  postal: "0600000",
} satisfies Json;

const NOT_FOUND_BODY = { response: { error: "Cities of postal code:'0000000' do not exist." } } satisfies Json;

afterEach(() => {
  vi.useRealTimers();
});

describe("createPostalLookup", () => {
  it("ti-postal-found: 実測の 1000001 の応答から、label が city + town、緯度が y、経度が x の候補を 1 件返す", async () => {
    const { port } = portOf(() => json(located(CHIYODA)));

    const result = await port.lookup("1000001");

    expect(result).toEqual({
      ok: true,
      value: [{ label: "千代田区千代田", prefecture: "東京都", latitude: 35.684473, longitude: 139.753336 }],
    });
  });

  it("ti-postal-multi: 都府県をまたぐ 2 件の応答は 2 件の候補を返し、town が「（その他）」の件の label は city だけ", async () => {
    const multi = candidatesOf(await portOf(() => json(located(KISOSAKI, YATOMI))).port.lookup("4980000"));
    const other = candidatesOf(await portOf(() => json(located(SAPPORO))).port.lookup("0600000"));

    expect([multi.map((candidate) => candidate.prefecture), other.map((candidate) => candidate.label)]).toEqual([
      ["三重県", "愛知県"],
      ["札幌市中央区"],
    ]);
  });

  it("ti-postal-multi: town が空の件の label も city だけ", async () => {
    const { port } = portOf(() => json(located({ ...CHIYODA, town: "" })));

    expect(candidatesOf(await port.lookup("1000001")).map((candidate) => candidate.label)).toEqual(["千代田区"]);
  });

  it("ti-postal-multi: label は FIELD_CHAR_LIMITS.cityLabel 文字で切る", async () => {
    const city = "あ".repeat(30);
    const town = "い".repeat(30);
    const { port } = portOf(() => json(located({ ...CHIYODA, city, town })));

    const [candidate] = candidatesOf(await port.lookup("1000001"));

    expect(candidate?.label).toBe(`${city}${"い".repeat(FIELD_CHAR_LIMITS.cityLabel - city.length)}`);
  });

  it("ti-postal-multi: 同じ label と prefecture の件は最初の 1 件だけ残し、prefecture が違えば残す", async () => {
    const sameLabelOtherTown = { ...CHIYODA, town: "（その他）" };
    const sameLabelOtherPrefecture = { ...SAPPORO, prefecture: "東京都" };
    const { port } = portOf(() =>
      json(located(SAPPORO, { ...SAPPORO, x: "141.0", y: "43.0" }, sameLabelOtherPrefecture, CHIYODA, sameLabelOtherTown)),
    );

    const candidates = candidatesOf(await port.lookup("1000001"));

    expect(candidates.map(({ label, prefecture, latitude }) => [label, prefecture, latitude])).toEqual([
      ["札幌市中央区", "北海道", 43.041916],
      ["札幌市中央区", "東京都", 43.041916],
      ["千代田区千代田", "東京都", 35.684473],
      ["千代田区", "東京都", 35.684473],
    ]);
  });

  it("ti-postal-multi: 緯度・経度が数にならない件と範囲外の件は捨て、残った件を返す。境界の値は残す", async () => {
    const dropped = [
      { ...CHIYODA, city: "緯度が文字", y: "abc" },
      { ...CHIYODA, city: "経度が空", x: "" },
      { ...CHIYODA, city: "緯度が範囲外", y: "90.000001" },
      { ...CHIYODA, city: "経度が範囲外", x: "-180.000001" },
    ];
    const kept = [
      { ...CHIYODA, city: "北の端", y: "90", x: "180" },
      { ...CHIYODA, city: "南の端", y: "-90", x: "-180" },
    ];
    const { port } = portOf(() => json(located(...dropped, ...kept)));

    const candidates = candidatesOf(await port.lookup("1000001"));

    expect(candidates.map(({ latitude, longitude }) => [latitude, longitude])).toEqual([
      [90, 180],
      [-90, -180],
    ]);
  });

  it.each(["1000001", "100-0001", "１００－０００１"])(
    "ti-postal-request: 入力「%s」は、https の固定の宛先に method と正規化した 7 桁を付けて、redirect を error にして要求する",
    async (input) => {
      const { port, calls } = portOf(() => json(located(CHIYODA)));

      await port.lookup(input);

      expect(calls.map(({ url, init }) => [url, init?.redirect])).toEqual([
        ["https://geoapi.heartrails.com/api/json?method=searchByPostal&postal=1000001", "error"],
      ]);
      expect(calls[0]?.init?.signal).toBeInstanceOf(AbortSignal);
    },
  );
});

describe("createPostalLookup の失敗", () => {
  const codeOf = async (input: string, respond: Responder): Promise<string> => {
    const result = await portOf(respond).port.lookup(input);
    return result.ok ? "ok" : result.code;
  };

  it("ti-postal-failures: 7 桁でない入力は外へ出ずに postal-invalid。error の応答と location 0 件は postal-not-found、HTTP 500 と接続の失敗は postal-network、JSON でない本文と緯度が数にならない本文は postal-bad-response", async () => {
    const invalid = portOf(() => json(located(CHIYODA)));
    const invalidResult = await invalid.port.lookup("12345");

    const codes = [
      invalidResult.ok ? "ok" : invalidResult.code,
      await codeOf("0000000", () => json(NOT_FOUND_BODY)),
      await codeOf("1000001", () => json(located())),
      await codeOf("1000001", () => new Response("Internal Server Error", { status: 500 })),
      await codeOf("1000001", unreachable),
      await codeOf("1000001", () => new Response("<html>bad gateway</html>")),
      await codeOf("1000001", () => json(located({ ...CHIYODA, y: "北緯" }))),
    ];

    expect({ codes, fetchCallsForInvalid: invalid.calls.length }).toEqual({
      codes: [
        "postal-invalid",
        "postal-not-found",
        "postal-not-found",
        "postal-network",
        "postal-network",
        "postal-bad-response",
        "postal-bad-response",
      ],
      fetchCallsForInvalid: 0,
    });
  });

  it.each([
    { name: "HTTP 301（リダイレクトは追わない）", code: "postal-network", respond: () => new Response(null, { status: 301, headers: { location: "https://example.com/" } }) },
    { name: "HTTP 204", code: "postal-network", respond: () => new Response(null, { status: 204 }) },
    { name: "error の応答に HTTP 500", code: "postal-network", respond: () => json(NOT_FOUND_BODY, 500) },
    { name: "error と location が同居する応答", code: "postal-not-found", respond: () => json({ response: { ...NOT_FOUND_BODY.response, location: [CHIYODA] } }) },
    { name: "空の本文", code: "postal-bad-response", respond: () => new Response("") },
    { name: "response の無い JSON", code: "postal-bad-response", respond: () => json({}) },
    { name: "location が配列でない応答", code: "postal-bad-response", respond: () => json({ response: { location: "なし" } }) },
    { name: "city の無い件", code: "postal-bad-response", respond: () => json(located({ town: "千代田", x: "139.7", y: "35.6", prefecture: "東京都" })) },
    { name: "緯度が範囲外の 1 件だけの応答", code: "postal-bad-response", respond: () => json(located({ ...CHIYODA, y: "91" })) },
    { name: "経度が範囲外の 1 件だけの応答", code: "postal-bad-response", respond: () => json(located({ ...CHIYODA, x: "181" })) },
  ])("ti-postal-failures: $name は $code", async ({ code, respond }) => {
    expect(await codeOf("1000001", respond)).toBe(code);
  });
});

describe("createPostalLookup の上限", () => {
  const paddedTo = (bytes: number): string => {
    const text = JSON.stringify(located(CHIYODA));
    return text + " ".repeat(bytes - new TextEncoder().encode(text).length);
  };

  const manyLocations = (count: number): readonly Json[] =>
    Array.from({ length: count }, (_, index) => ({ ...CHIYODA, city: `区${index}` }));

  it("ti-postal-limits: 65536 バイトちょうどの本文は読み、65537 バイトは postal-too-large。応答が終わらない要求は 5 秒（偽の時計）で postal-timeout。11 件の応答は 10 件に切る", async () => {
    const atLimit = await portOf(() => new Response(paddedTo(POSTAL.maxBytes))).port.lookup("1000001");
    const overLimit = await portOf(() => new Response(paddedTo(POSTAL.maxBytes + 1))).port.lookup("1000001");
    const many = candidatesOf(await portOf(() => json(located(...manyLocations(POSTAL.maxCandidates + 1)))).port.lookup("1000001"));

    vi.useFakeTimers();
    const pending = portOf(hangUntilAborted).port.lookup("1000001");
    const settled = vi.fn();
    void pending.then(settled);
    await vi.advanceTimersByTimeAsync(POSTAL.timeoutMs - 1);
    const settledBeforeTimeout = settled.mock.calls.length;
    await vi.advanceTimersByTimeAsync(1);
    const slow = await pending;

    expect(settledBeforeTimeout).toBe(0);
    expect([atLimit.ok, overLimit, slow, many.length]).toEqual([
      true,
      { ok: false, code: "postal-too-large" },
      { ok: false, code: "postal-timeout" },
      POSTAL.maxCandidates,
    ]);
  });

  it("ti-postal-limits: 本文を maxBytes を超えて読み続けない", async () => {
    const chunk = new Uint8Array(1024).fill(0x20);
    const progress = { pulled: 0 };
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        progress.pulled += 1;
        return controller.enqueue(chunk);
      },
    });
    const { port } = portOf(() => new Response(body));

    const result = await port.lookup("1000001");

    expect(result).toEqual({ ok: false, code: "postal-too-large" });
    expect(progress.pulled).toBeLessThanOrEqual(POSTAL.maxBytes / chunk.byteLength + 2);
  });
});
