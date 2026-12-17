import { describe, expect, it } from "vitest";
import { createVersionedUrls, withVersion } from "../../../src/renderer/app/versioned-url";

const IMAGE_URL = "app://room/models/user/mini-costume/parts/face_base.png";
const BACKGROUND_URL = "app://room/models/user/mini-costume/room_bg.jpg";

describe("versioned-url", () => {
  it("th-versioned-url-sequence: 同じ URL を続けて通すと、呼ぶたびに違う URL になり、どれも元の pathname を保つ", () => {
    const versioned = createVersionedUrls();
    const urls = [versioned(IMAGE_URL), versioned(IMAGE_URL), versioned(BACKGROUND_URL), versioned(IMAGE_URL)];
    expect({
      distinct: new Set(urls).size,
      pathnames: urls.map((url) => new URL(url).pathname),
      origins: urls.map((url) => new URL(url).origin),
    }).toEqual({
      distinct: urls.length,
      pathnames: [IMAGE_URL, IMAGE_URL, BACKGROUND_URL, IMAGE_URL].map((url) => new URL(url).pathname),
      origins: urls.map(() => new URL(IMAGE_URL).origin),
    });
  });

  it("th-versioned-url-sequence: 版が同じなら同じ URL、違えば違う URL になる", () => {
    expect([withVersion(IMAGE_URL, 1) === withVersion(IMAGE_URL, 1), withVersion(IMAGE_URL, 1) === withVersion(IMAGE_URL, 2)]).toEqual([true, false]);
  });

  it("th-versioned-url-query: 既に query が在る URL は、元の query を残したまま版が足される", () => {
    const parsed = new URL(withVersion(`${IMAGE_URL}?scale=2&name=a%20b`, 7));
    expect({ pathname: parsed.pathname, scale: parsed.searchParams.get("scale"), name: parsed.searchParams.get("name") }).toEqual({
      pathname: new URL(IMAGE_URL).pathname,
      scale: "2",
      name: "a b",
    });
    expect(parsed.searchParams.size).toBe(3);
  });
});
