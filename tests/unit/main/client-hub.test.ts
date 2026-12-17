import { describe, expect, it, vi } from "vitest";
import { RELAY } from "../../../src/contract/types";
import type { PresenceMode } from "../../../src/contract/types";
import { createClientHub } from "../../../src/main/services/client-hub";
import type { HubClient } from "../../../src/main/services/client-hub";

const client = (id: string, send: (text: string) => void = () => undefined): HubClient => ({ id, send });

describe("client hub: presence", () => {
  it("tu-hub-presence: 0 本と presence 前は hidden、auto と manual を集約し、変わった時だけ通知する", () => {
    const hub = createClientHub();
    const changes: PresenceMode[] = [];
    hub.onPresenceChange((mode) => changes.push(mode));

    expect(hub.presenceMode()).toBe("hidden");

    hub.add(client("a"));
    expect(hub.presenceMode()).toBe("hidden");

    hub.setPresence("a", "auto");
    const removeB = hub.add(client("b"));
    expect(hub.presenceMode()).toBe("auto");

    hub.setPresence("b", "manual");
    expect(hub.presenceMode()).toBe("manual");
    hub.setPresence("b", "manual");

    removeB();
    expect(hub.presenceMode()).toBe("auto");
    expect(changes).toEqual(["auto", "manual", "auto"]);
  });

  it("tu-hub-presence: 最後の client が外れると hidden に戻り通知する", () => {
    const hub = createClientHub();
    const changes: PresenceMode[] = [];
    hub.onPresenceChange((mode) => changes.push(mode));
    const remove = hub.add(client("a"));
    hub.setPresence("a", "manual");

    remove();

    expect(hub.presenceMode()).toBe("hidden");
    expect(changes).toEqual(["manual", "hidden"]);
  });

  it("tu-hub-presence: 外れた client の presence は無視する", () => {
    const hub = createClientHub();
    const remove = hub.add(client("a"));
    remove();

    hub.setPresence("a", "manual");

    expect(hub.presenceMode()).toBe("hidden");
  });
});

describe("client hub: watch", () => {
  it("tu-hub-watch: 接続ごとの最後の watch の和集合を返し、同じ id は 1 回、null は除き、在席が hidden の接続の watch も含める", () => {
    const hub = createClientHub();
    hub.add(client("a"));
    hub.add(client("b"));
    hub.add(client("c"));
    hub.add(client("d"));
    expect(hub.watchedChats()).toEqual([]);

    hub.setPresence("a", "manual");
    hub.setWatch("a", "x");
    hub.setWatch("b", "y");
    hub.setWatch("c", "x");
    hub.setWatch("d", null);

    expect(hub.presenceMode()).toBe("manual");
    expect([...hub.watchedChats()].sort()).toEqual(["x", "y"]);

    hub.setWatch("b", "z");
    hub.setPresence("b", "auto");
    hub.setPresence("b", "hidden");
    expect([...hub.watchedChats()].sort()).toEqual(["x", "z"]);
  });

  it("tu-hub-watch: 接続が閉じるとその watch が外れ、null を送った接続の watch も外れる", () => {
    const hub = createClientHub();
    const removeA = hub.add(client("a"));
    hub.add(client("b"));
    hub.setWatch("a", "x");
    hub.setWatch("b", "y");

    removeA();
    expect(hub.watchedChats()).toEqual(["y"]);

    hub.setWatch("b", null);
    expect(hub.watchedChats()).toEqual([]);
  });

  it("tu-hub-watch: 外れた接続の watch は無視する", () => {
    const hub = createClientHub();
    const remove = hub.add(client("a"));
    remove();

    hub.setWatch("a", "x");

    expect(hub.watchedChats()).toEqual([]);
  });

  it("tu-hub-watch: watch は在席を変えない", () => {
    const hub = createClientHub();
    const changes: PresenceMode[] = [];
    hub.onPresenceChange((mode) => changes.push(mode));
    hub.add(client("a"));
    hub.setPresence("a", "auto");

    hub.setWatch("a", "x");

    expect({ mode: hub.presenceMode(), changes }).toEqual({ mode: "auto", changes: ["auto"] });
  });
});

describe("client hub: cap and broadcast", () => {
  it("tu-hub-cap: 上限未満なら受け付け、上限で拒み、1 本外すと受け付ける", () => {
    const hub = createClientHub();
    const removers = Array.from({ length: RELAY.maxClients }, (_, index) => {
      const accepted = hub.canAccept();
      const remove = hub.add(client(`c${index}`));
      return { accepted, remove };
    });

    expect(removers.every((entry) => entry.accepted)).toBe(true);
    expect(hub.canAccept()).toBe(false);

    removers[0]?.remove();
    expect(hub.canAccept()).toBe(true);
  });

  it("tu-hub-cap: broadcast は send が投げる client があっても他へ送る", () => {
    const hub = createClientHub();
    const received: string[] = [];
    hub.add(
      client("bad", () => {
        throw new Error("closed");
      }),
    );
    hub.add(client("good", (text) => received.push(text)));

    hub.broadcast({ type: "link-changed", link: "connected" });

    expect(received.map((text) => JSON.parse(text))).toEqual([{ type: "link-changed", link: "connected" }]);
  });

  it("tu-hub-cap: 外した client へは送らない", () => {
    const hub = createClientHub();
    const send = vi.fn();
    const remove = hub.add(client("a", send));
    remove();

    hub.broadcast({ type: "link-changed", link: "disconnected" });

    expect(send).not.toHaveBeenCalled();
  });
});
