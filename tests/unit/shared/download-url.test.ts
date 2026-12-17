import { describe, expect, it } from "vitest";
import { IRODORI_MODEL, IRODORI_RUNTIMES } from "../../../src/contract/types";
import { checkDownloadUrl } from "../../../src/shared/download-url";

const contractUrls = [
  ...Object.values(IRODORI_RUNTIMES).flatMap((runtime) => [runtime.url, runtime.sumsUrl]),
  IRODORI_MODEL.url,
];

const redirectedUrls = [
  "https://release-assets.githubusercontent.com/github-production-release-asset/1/2?sp=r&sig=x",
  "https://us.aws.cdn.hf.co/repos/aa/bb/Irodori-TTS-1.3B-MF-v5-Q8_0.gguf?X-Amz-Signature=x",
];

const allowed = [
  ...contractUrls,
  ...redirectedUrls,
  "https://GitHub.com/nyosegawa/speech.cpp/releases/download/v0.18.1/SHA256SUMS",
  "https://github.com:443/nyosegawa/speech.cpp/releases/download/v0.18.1/SHA256SUMS",
];

const rejected = [
  "http://github.com/nyosegawa/speech.cpp/releases/download/v0.18.1/SHA256SUMS",
  "ftp://github.com/nyosegawa/speech.cpp/releases/download/v0.18.1/SHA256SUMS",
  "https://example.com/speech.zip",
  "https://evil-hf.co/Irodori-TTS-1.3B-MF-v5-Q8_0.gguf",
  "https://hf.co/Irodori-TTS-1.3B-MF-v5-Q8_0.gguf",
  "https://github.com.evil.example/nyosegawa/speech.cpp",
  "https://evil-github.com/nyosegawa/speech.cpp",
  "https://github.com@evil.example/nyosegawa/speech.cpp",
  "https://user:pass@github.com/nyosegawa/speech.cpp",
  "https://token@github.com/nyosegawa/speech.cpp",
  "https://github.com:8443/nyosegawa/speech.cpp",
  "https://us.aws.cdn.hf.co:8443/repos/aa/bb/model.gguf",
  "github.com/nyosegawa/speech.cpp",
  "not a url",
  "",
];

describe("取得の宛先の検査", () => {
  it("ts-download-url-allowed: 契約の URL とリダイレクト先（release-assets.githubusercontent.com・us.aws.cdn.hf.co）は通る", () => {
    expect(allowed.filter((url) => !checkDownloadUrl(url))).toEqual([]);
  });

  it("ts-download-url-rejected: http・許していないホスト・evil-hf.co・github.com.evil.example・資格情報つき・ポートつき・URL でない文字列は通らない", () => {
    expect(rejected.filter((url) => checkDownloadUrl(url))).toEqual([]);
  });
});
