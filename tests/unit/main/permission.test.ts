import { describe, expect, it } from "vitest";
import { APP_PROTOCOL } from "../../../src/contract/types";
import { isPermissionAllowed } from "../../../src/main/app/permission";

const CLIPBOARD_WRITE = "clipboard-sanitized-write";

const OTHER_PERMISSIONS = [
  "clipboard-read",
  "media",
  "mediaKeySystem",
  "geolocation",
  "notifications",
  "midi",
  "midiSysex",
  "pointerLock",
  "fullscreen",
  "openExternal",
  "fileSystem",
  "hid",
  "serial",
  "usb",
  "idle-detection",
  "window-management",
  "unknown",
  "",
];

const OTHER_REQUESTERS = [
  "app://room/models/builtin/violet-gothic/parts/face_base.png",
  "app://room/renderer/index.html/extra",
  "app://other/renderer/index.html",
  "https://example.com/",
  `${APP_PROTOCOL.entry}?x=1`,
  "file:///etc/hosts",
  "about:blank",
  "",
];

describe("isPermissionAllowed", () => {
  it("お部屋の画面（entry）からの clipboard-sanitized-write は許す", () => {
    expect(isPermissionAllowed(CLIPBOARD_WRITE, APP_PROTOCOL.entry)).toBe(true);
  });

  it.each(OTHER_PERMISSIONS)("お部屋の画面からでも、権限 %j は許さない", (permission) => {
    expect(isPermissionAllowed(permission, APP_PROTOCOL.entry)).toBe(false);
  });

  it.each(OTHER_REQUESTERS)("要求元が %j のときは、clipboard-sanitized-write でも許さない", (requestingUrl) => {
    expect(isPermissionAllowed(CLIPBOARD_WRITE, requestingUrl)).toBe(false);
  });
});
