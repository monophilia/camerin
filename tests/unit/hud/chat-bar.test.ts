import { describe, expect, it } from "vitest";
import { FIELD_CHAR_LIMITS, UI_ATTRIBUTE, UI_MARKS, UI_MESSAGES } from "../../../src/contract/types";
import type { OrcaChat } from "../../../src/contract/types";
import { createChatBar } from "../../../src/renderer/hud/chat-bar";
import type { ChatBarView } from "../../../src/renderer/hud/chat-bar";
import { CHAT_SENDING_ATTRIBUTE } from "../../../src/renderer/hud/chat-send";

const BAR_MARKS = [UI_MARKS.chatBar, UI_MARKS.chatTarget, UI_MARKS.chatInput, UI_MARKS.chatSend];

const selectorOf = (mark: string): string => `[${UI_ATTRIBUTE}="${mark}"]`;

const chat = (id: string, title: string, isHome = false): OrcaChat => ({
  id,
  title,
  state: "idle",
  isHome,
  summary: null,
  lastActivityAt: "",
});

const HOME = chat("home", "Home", true);
const C1 = chat("c1", "調査");
const C2 = chat("c2", "実装");

const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const deferred = (): { readonly promise: Promise<boolean>; readonly resolve: (value: boolean) => void } => {
  const holder: { resolve: (value: boolean) => void } = { resolve: () => undefined };
  const promise = new Promise<boolean>((resolve) => {
    holder.resolve = resolve;
  });
  return { promise, resolve: (value) => holder.resolve(value) };
};

const mount = (send: (chatId: string, text: string) => Promise<boolean> = () => Promise.resolve(true)) => {
  const root = document.createElement("div");
  document.body.replaceChildren(root);
  const sent: (readonly [string, string])[] = [];
  const opened = { count: 0 };
  const bar = createChatBar(root, {
    onSend: (chatId, text) => {
      sent.push([chatId, text]);
      return send(chatId, text);
    },
    onOpenChat: () => {
      opened.count += 1;
    },
  });
  const show = (view: Partial<ChatBarView> = {}): void => {
    bar.update({ connected: true, chats: [HOME, C1], selectedChatId: null, sendingChatIds: new Set(), ...view });
  };
  const query = <T extends HTMLElement>(mark: string): T | null => root.querySelector<T>(selectorOf(mark));
  return {
    root,
    bar,
    sent,
    opened,
    show,
    input: () => query<HTMLInputElement>(UI_MARKS.chatInput),
    send: () => query<HTMLButtonElement>(UI_MARKS.chatSend),
    target: () => query<HTMLButtonElement>(UI_MARKS.chatTarget),
  };
};

const typeInto = (input: HTMLInputElement | null, value: string): void => {
  if (input === null) return;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
};

const pressEnter = (input: HTMLInputElement | null, init: KeyboardEventInit = {}): void => {
  input?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...init }));
};

describe("チャット欄", () => {
  it("th-chat-bar-hidden: 未接続の間はチャット欄が DOM に無く height は 0、接続すると DOM に在り、未接続に戻ると要素がすべて消える", () => {
    const { root, bar, show } = mount();
    const before = root.querySelector(selectorOf(UI_MARKS.chatBar));
    bar.update({ connected: false, chats: [HOME], selectedChatId: null, sendingChatIds: new Set() });
    const afterDisconnectedUpdate = root.querySelector(selectorOf(UI_MARKS.chatBar));
    show();
    const after = root.querySelector(selectorOf(UI_MARKS.chatBar)) instanceof HTMLElement;
    const marksWhileConnected = BAR_MARKS.filter((mark) => root.querySelector(selectorOf(mark)) !== null);
    bar.update({ connected: false, chats: [HOME], selectedChatId: null, sendingChatIds: new Set() });
    const marksAfterDisconnect = BAR_MARKS.filter((mark) => root.querySelector(selectorOf(mark)) !== null);
    expect([before, afterDisconnectedUpdate, bar.height(), after]).toEqual([null, null, 0, true]);
    expect([marksWhileConnected, marksAfterDisconnect]).toEqual([BAR_MARKS, []]);
  });

  it("th-chat-bar-target: 送り先は、選んだチャット、無ければホーム、ホームも無ければ先頭。選んだチャットが一覧から消えたらホームに戻る", () => {
    const { target, show } = mount();
    const read = (view: Partial<ChatBarView>): readonly [string | null | undefined, string | null | undefined] => {
      show(view);
      return [target()?.getAttribute("data-chat-id"), target()?.textContent];
    };
    const selected = read({ chats: [C1, HOME, C2], selectedChatId: "c2" });
    const fallbackHome = read({ chats: [C1, HOME, C2], selectedChatId: null });
    const fallbackFirst = read({ chats: [C1, C2], selectedChatId: null });
    const removedSelection = read({ chats: [C1, HOME], selectedChatId: "c2" });
    expect([selected, fallbackHome, fallbackFirst, removedSelection]).toEqual([
      ["c2", "実装"],
      ["home", "Home"],
      ["c1", "調査"],
      ["home", "Home"],
    ]);
  });

  it("th-chat-bar-target: chat-target を押すとチャットのパネルを開く操作が呼ばれる", () => {
    const { target, show, opened } = mount();
    show();
    target()?.click();
    expect(opened.count).toBe(1);
  });

  it("th-chat-bar-send: Enter と送信のボタンで、前後の空白を除いた本文を送り、成功で入力が空になる。送っている間は入力と送信を押せない", async () => {
    const pending = deferred();
    const { input, send, show, sent } = mount(() => pending.promise);
    show();
    typeInto(input(), "  こんにちは  ");
    pressEnter(input());
    const disabledWhileSending = [input()?.disabled, send()?.disabled].every((disabled) => disabled === true);
    pressEnter(input());
    send()?.click();
    pending.resolve(true);
    await settled();
    const valueAfter = input()?.value;
    const enabledAfter = [input()?.disabled, send()?.disabled];
    typeInto(input(), "もう一度");
    send()?.click();
    await settled();
    expect({ sent, valueAfter, disabledWhileSending }).toEqual({
      sent: [
        ["home", "こんにちは"],
        ["home", "もう一度"],
      ],
      valueAfter: "",
      disabledWhileSending: true,
    });
    expect(enabledAfter).toEqual([false, false]);
  });

  it("th-chat-bar-send: 送り先のチャットが送信中の間は、data-sending を付けて入力と送信を押せない形にし、押しても送らない。送信中のチャットが送り先でなければ押せる", async () => {
    const { root, input, send, show, sent } = mount();
    const state = () => ({
      sending: root.querySelector(selectorOf(UI_MARKS.chatBar))?.hasAttribute(CHAT_SENDING_ATTRIBUTE),
      input: input()?.disabled,
      send: send()?.disabled,
    });
    show({ sendingChatIds: new Set(["home"]) });
    const whileSending = state();
    typeInto(input(), "待って");
    pressEnter(input());
    send()?.click();
    await settled();
    show({ sendingChatIds: new Set(["c1"]) });
    expect({ whileSending, sent, other: state() }).toEqual({
      whileSending: { sending: true, input: true, send: true },
      sent: [],
      other: { sending: false, input: false, send: false },
    });
  });

  it("th-chat-bar-send: 送っている間に画面を更新して送り先が替わっても、送り終わるまで入力と送信は押せない", async () => {
    const pending = deferred();
    const { input, send, show, sent } = mount(() => pending.promise);
    show();
    typeInto(input(), "こんにちは");
    pressEnter(input());
    show({ selectedChatId: "c1" });
    const whileSending = [input()?.disabled, send()?.disabled];
    pending.resolve(true);
    await settled();
    expect({ whileSending, after: [input()?.disabled, send()?.disabled], sent }).toEqual({
      whileSending: [true, true],
      after: [false, false],
      sent: [["home", "こんにちは"]],
    });
  });

  it("th-chat-bar-send: 選んだチャットへ送る。入力欄の案内は chatPlaceholder、入力は 1 行で上限は FIELD_CHAR_LIMITS.text", () => {
    const { input, send, show, sent } = mount();
    show({ chats: [HOME, C1], selectedChatId: "c1" });
    typeInto(input(), "選んだ先へ");
    send()?.click();
    expect({
      sent,
      placeholder: input()?.getAttribute("placeholder"),
      type: input()?.getAttribute("type"),
      maxlength: input()?.getAttribute("maxlength"),
      sendLabel: send()?.getAttribute("aria-label"),
    }).toEqual({
      sent: [["c1", "選んだ先へ"]],
      placeholder: UI_MESSAGES.chatPlaceholder,
      type: "text",
      maxlength: String(FIELD_CHAR_LIMITS.text),
      sendLabel: UI_MESSAGES.chatSend,
    });
  });

  it("th-chat-bar-no-send: 空白だけの本文と、変換の確定の Enter（isComposing）では送らない。失敗した時は本文が残る。チャットが 0 件の時は入力と送信を押せず、案内に「送り先のチャットがありません」", async () => {
    const blocked = mount();
    blocked.show();
    typeInto(blocked.input(), "   ");
    pressEnter(blocked.input());
    blocked.send()?.click();
    typeInto(blocked.input(), "変換中");
    pressEnter(blocked.input(), { isComposing: true });
    pressEnter(blocked.input(), { keyCode: 229 });
    const failing = mount(() => Promise.resolve(false));
    failing.show();
    typeInto(failing.input(), "残る本文");
    pressEnter(failing.input());
    await settled();
    const noChat = mount();
    noChat.show({ chats: [], selectedChatId: null });
    typeInto(noChat.input(), "宛先なし");
    pressEnter(noChat.input());
    noChat.send()?.click();
    expect({
      sent: blocked.sent.length + noChat.sent.length,
      kept: failing.input()?.value,
      disabled: [noChat.input()?.disabled, noChat.send()?.disabled].every((disabled) => disabled === true),
      placeholder: noChat.input()?.getAttribute("placeholder"),
    }).toEqual({ sent: 0, kept: "残る本文", disabled: true, placeholder: UI_MESSAGES.chatNoDestination });
    expect([failing.sent.length, failing.input()?.disabled, failing.send()?.disabled]).toEqual([1, false, false]);
  });

  it("th-chat-bar-no-send: 上限ちょうどの本文は送り、上限を超える本文は送らない", () => {
    const { input, show, sent } = mount();
    show();
    typeInto(input(), "あ".repeat(FIELD_CHAR_LIMITS.text + 1));
    pressEnter(input());
    const overLimit = sent.length;
    typeInto(input(), "あ".repeat(FIELD_CHAR_LIMITS.text));
    pressEnter(input());
    expect([overLimit, sent.map(([, text]) => text.length)]).toEqual([0, [FIELD_CHAR_LIMITS.text]]);
  });

  it("th-chat-bar-no-send: 送信が拒まれても（Promise が reject されても）入力と送信は押せる状態に戻り、本文が残る", async () => {
    const { input, send, show } = mount(() => Promise.reject(new Error("ipc")));
    show();
    typeInto(input(), "届かなかった本文");
    pressEnter(input());
    await settled();
    expect([input()?.value, input()?.disabled, send()?.disabled]).toEqual(["届かなかった本文", false, false]);
  });

  it("th-chat-bar-send: 送信のボタンを押して送り終えると、入力へフォーカスが移り、続けて打てる", async () => {
    const { input, send, show } = mount();
    show();
    typeInto(input(), "こんにちは");
    send()?.focus();
    send()?.click();
    await settled();
    expect(document.activeElement === input()).toBe(true);
  });

  it("th-chat-bar-send: 画面を更新しても入力の書きかけは残り、送り先の表示だけが替わる", () => {
    const { input, target, show } = mount();
    show();
    typeInto(input(), "書きかけ");
    show({ chats: [C1, HOME], selectedChatId: "c1" });
    expect([input()?.value, target()?.textContent]).toEqual(["書きかけ", "調査"]);
  });
});
