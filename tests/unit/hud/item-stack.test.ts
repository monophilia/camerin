import { afterEach, describe, expect, it, vi } from "vitest";
import { EMPTY_ORCA, ORCA_ONLY_UI, UI_ATTRIBUTE } from "../../../src/contract/types";
import type { ItemStatus, OrcaData, OrcaItem, OrcaQuestion } from "../../../src/contract/types";
import { createItemStack } from "../../../src/renderer/hud/item-stack";

const AT = "2026-12-15T09:00:00.000Z";
const LATER = "2026-12-15T09:05:00.000Z";

const item = (number: number, title: string, status: ItemStatus, updatedAt = AT): OrcaItem => ({
  number,
  title,
  description: "",
  doneMeans: "",
  status,
  chatId: null,
  updatedAt,
});

const question = (patch: Partial<OrcaQuestion> & Pick<OrcaQuestion, "id">): OrcaQuestion => ({
  itemNumber: null,
  text: "どれにしますか",
  options: [
    { label: "案A", detail: null },
    { label: "案B", detail: null },
  ],
  recommended: null,
  multi: false,
  allowFreeText: true,
  askedAt: AT,
  answered: false,
  ...patch,
});

const mount = () => {
  const root = document.createElement("div");
  document.body.replaceChildren(root);
  const stack = createItemStack(root, { answer: () => Promise.resolve(true), openOrca: () => undefined, canOpenOrca: true });
  const render = (next: Partial<OrcaData>): void => {
    stack.render({ ...EMPTY_ORCA, ...next }, "connected");
  };
  return { root, render };
};

const freeText = (root: ParentNode, questionId: string): HTMLInputElement | null =>
  root.querySelector<HTMLInputElement>(`[data-question-id="${questionId}"] [name="free-text"]`);

const optionsOf = (root: ParentNode, questionId: string): readonly HTMLInputElement[] =>
  Array.from(root.querySelectorAll<HTMLInputElement>(`[data-question-id="${questionId}"] [name="option"]`));

const titlesOf = (root: ParentNode): readonly (string | null)[] =>
  Array.from(root.querySelectorAll('[data-card="item"] .card-title'), (title) => title.textContent);

const typeInto = (input: HTMLInputElement | null, value: string): void => {
  if (input === null) return;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
};

describe("item スタックの再描画で、入力中の質問が保たれる", () => {
  it("入力中の質問を持つ item の updatedAt だけが変わっても、選択と自由入力の書きかけが残る", () => {
    const { root, render } = mount();
    const questions = [question({ id: "q1", itemNumber: 1 })];
    render({ items: [item(1, "確認", "needs-you")], questions });
    optionsOf(root, "q1")[1]?.click();
    typeInto(freeText(root, "q1"), "書きかけ");
    render({ items: [item(1, "確認", "needs-you", LATER)], questions });
    expect([optionsOf(root, "q1").map((option) => option.checked), freeText(root, "q1")?.value]).toEqual([
      [false, true],
      "書きかけ",
    ]);
  });

  it("同じ item に 2 つ目の質問が足されても、1 つ目の質問の書きかけが残り、2 つ目の質問も出る", () => {
    const { root, render } = mount();
    const first = question({ id: "q1", itemNumber: 1 });
    render({ items: [item(1, "確認", "needs-you")], questions: [first] });
    typeInto(freeText(root, "q1"), "書きかけ");
    render({ items: [item(1, "確認", "needs-you")], questions: [first, question({ id: "q2", itemNumber: 1 })] });
    expect([freeText(root, "q1")?.value, freeText(root, "q2")?.value]).toEqual(["書きかけ", ""]);
  });

  it("item の題が変わると題は更新され、入力中の質問の書きかけは残る", () => {
    const { root, render } = mount();
    const questions = [question({ id: "q1", itemNumber: 1 })];
    render({ items: [item(1, "確認", "needs-you")], questions });
    typeInto(freeText(root, "q1"), "書きかけ");
    render({ items: [item(1, "題が変わった", "needs-you")], questions });
    expect([titlesOf(root), freeText(root, "q1")?.value]).toEqual([["題が変わった"], "書きかけ"]);
  });

  it("同じカードの別の質問が回答済みになっても、まだ答えていない質問の書きかけが残る", () => {
    const { root, render } = mount();
    const answeredLater = question({ id: "q1", itemNumber: 1 });
    const typing = question({ id: "q2", itemNumber: 1 });
    render({ items: [item(1, "確認", "needs-you")], questions: [answeredLater, typing] });
    typeInto(freeText(root, "q2"), "書きかけ");
    render({ items: [item(1, "確認", "needs-you")], questions: [{ ...answeredLater, answered: true }, typing] });
    expect([
      root.querySelectorAll('[data-question-id="q1"] .question-answered').length,
      freeText(root, "q2")?.value,
    ]).toEqual([1, "書きかけ"]);
  });

  it("item に付かない質問のカードでも、再描画で書きかけが残る", () => {
    const { root, render } = mount();
    const free = question({ id: "q-free" });
    render({ questions: [free] });
    typeInto(freeText(root, "q-free"), "書きかけ");
    render({ questions: [free] });
    expect(freeText(root, "q-free")?.value).toBe("書きかけ");
  });

  it("聞き直された質問（askedAt が変わった同じ ID）は、新しい質問として作り直される", () => {
    const { root, render } = mount();
    const items = [item(1, "確認", "needs-you")];
    render({ items, questions: [question({ id: "q1", itemNumber: 1 })] });
    typeInto(freeText(root, "q1"), "古い書きかけ");
    render({ items, questions: [question({ id: "q1", itemNumber: 1, askedAt: LATER })] });
    expect(freeText(root, "q1")?.value).toBe("");
  });
});

describe("item スタックの並びの更新で、残るカードの要素は動かない", () => {
  it("前のカードが消えても、後ろのカードの入力欄のフォーカスが保たれる", () => {
    const { root, render } = mount();
    const questions = [question({ id: "q2", itemNumber: 2 })];
    render({ items: [item(1, "前", "needs-you"), item(2, "後", "needs-you")], questions });
    const input = freeText(root, "q2");
    input?.focus();
    render({ items: [item(2, "後", "needs-you")], questions });
    expect([document.activeElement === input, freeText(root, "q2") === input]).toEqual([true, true]);
  });

  it("前に新しいカードが足されても、後ろのカードの入力欄のフォーカスが保たれる", () => {
    const { root, render } = mount();
    const questions = [question({ id: "q2", itemNumber: 2 })];
    render({ items: [item(2, "後", "needs-you")], questions });
    const input = freeText(root, "q2");
    input?.focus();
    render({ items: [item(1, "前", "needs-you"), item(2, "後", "needs-you")], questions });
    expect([document.activeElement === input, titlesOf(root)]).toEqual([true, ["前", "後"]]);
  });

  it("status が変わって並びが変わると、カードは status の順に並び直る", () => {
    const { root, render } = mount();
    render({ items: [item(1, "一", "needs-you"), item(2, "二", "in-progress"), item(3, "三", "planned")] });
    render({ items: [item(1, "一", "waiting"), item(2, "二", "in-progress"), item(3, "三", "planned")] });
    expect(titlesOf(root)).toEqual(["二", "一", "三"]);
  });

  it("item が閉じても、質問が残っていれば単独の質問カードとして出る", () => {
    const { root, render } = mount();
    const questions = [question({ id: "q1", itemNumber: 1 })];
    render({ items: [item(1, "確認", "needs-you")], questions });
    render({ items: [item(1, "確認", "done")], questions });
    expect([
      Array.from(root.querySelectorAll("[data-card]"), (card) => card.getAttribute("data-card")),
      freeText(root, "q1") !== null,
    ]).toEqual([["question"], true]);
  });
});

const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const deferred = (): { readonly promise: Promise<boolean>; readonly resolve: (value: boolean) => void } => {
  const holder: { resolve: (value: boolean) => void } = { resolve: () => undefined };
  const promise = new Promise<boolean>((resolve) => {
    holder.resolve = resolve;
  });
  return { promise, resolve: (value) => holder.resolve(value) };
};

const ASKED = "cli:7:e2:0";

const mountAnswering = (answer: (questionId: string, selected: readonly number[], freeText: string | null) => Promise<boolean>) => {
  const root = document.createElement("div");
  document.body.replaceChildren(root);
  const answered: (readonly [string, readonly number[], string | null])[] = [];
  const stack = createItemStack(root, {
    answer: (questionId, selected, text) => {
      answered.push([questionId, selected, text]);
      return answer(questionId, selected, text);
    },
    openOrca: () => undefined,
    canOpenOrca: true,
  });
  stack.render(
    { ...EMPTY_ORCA, items: [item(7, "確認", "needs-you")], questions: [question({ id: ASKED, itemNumber: 7, allowFreeText: true })] },
    "connected",
  );
  const block = (): Element | null => root.querySelector(`[data-question-id="${ASKED}"]`);
  const submit = (): HTMLButtonElement | null => root.querySelector<HTMLButtonElement>(`[data-question-id="${ASKED}"] [name="answer"]`);
  return { root, answered, block, submit };
};

describe("質問カードの回答は、結果を待ってから回答済みにする", () => {
  it("th-question-answer-route: 回答は id・選んだ添字・自由入力を渡し、待っている間は送信を押せず、true が返ってから回答済みの表示になる", async () => {
    const pending = deferred();
    const { root, answered, block, submit } = mountAnswering(() => pending.promise);
    optionsOf(root, ASKED)[0]?.click();
    typeInto(freeText(root, ASKED), "急ぎ");
    submit()?.click();
    const disabledWhileSending = submit()?.disabled;
    const answeredWhileSending = block()?.getAttribute("data-answered");
    submit()?.click();
    pending.resolve(true);
    await settled();
    expect({ answered, disabledWhileSending, afterOk: block()?.getAttribute("data-answered") }).toEqual({
      answered: [[ASKED, [0], "急ぎ"]],
      disabledWhileSending: true,
      afterOk: "true",
    });
    expect([answeredWhileSending, root.querySelectorAll(".question-answered").length, submit()]).toEqual(["false", 1, null]);
  });

  it("th-question-answer-failed: actions.answer が false を返したら、質問カードはフォームのまま（選択と入力が残り、送信を押せる）で、答え直せる", async () => {
    const results = [false, true];
    const { root, answered, block, submit } = mountAnswering(() => Promise.resolve(results.shift() ?? false));
    optionsOf(root, ASKED)[0]?.click();
    typeInto(freeText(root, ASKED), "急ぎ");
    const form = block();
    submit()?.click();
    await settled();
    expect({
      answered: block()?.getAttribute("data-answered"),
      checked: optionsOf(root, ASKED)[0]?.checked,
      text: freeText(root, ASKED)?.value,
      disabled: submit()?.disabled,
    }).toEqual({ answered: "false", checked: true, text: "急ぎ", disabled: false });
    expect(block() === form).toBe(true);
    submit()?.click();
    await settled();
    expect([answered.length, block()?.getAttribute("data-answered")]).toEqual([2, "true"]);
  });

  it("th-question-answer-failed: actions.answer が拒まれても（Promise が reject されても）フォームのまま答え直せる", async () => {
    const { root, block, submit } = mountAnswering(() => Promise.reject(new Error("ipc")));
    optionsOf(root, ASKED)[1]?.click();
    submit()?.click();
    await settled();
    expect([block()?.getAttribute("data-answered"), optionsOf(root, ASKED)[1]?.checked, submit()?.disabled]).toEqual(["false", true, false]);
  });
});

const toggleOf = (root: ParentNode): HTMLButtonElement | null => root.querySelector<HTMLButtonElement>('[data-ui="item-stack-toggle"]');
const listHidden = (root: ParentNode): boolean | undefined => root.querySelector(".stack-list")?.hasAttribute("hidden");
const pressEscape = (): void => {
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
};

describe("item スタックは既定で畳んだチップだけを出す", () => {
  it("th-stack-chip: 接続中で表示するカードがあれば、畳んだチップだけを出し、カードの一覧は隠す", () => {
    const { root, render } = mount();
    render({ items: [item(1, "一", "in-progress"), item(2, "二", "planned")] });
    expect({
      expanded: toggleOf(root)?.getAttribute("aria-expanded"),
      hidden: listHidden(root),
      label: toggleOf(root)?.querySelector(".stack-toggle-label")?.textContent,
      attention: toggleOf(root)?.getAttribute("data-attention"),
    }).toEqual({ expanded: "false", hidden: true, label: "Orca の item 2 件", attention: "false" });
  });

  it("th-stack-chip: 要確認の item か未回答の質問があれば、チップは要確認の件数を強調して出す", () => {
    const { root, render } = mount();
    render({
      items: [item(1, "一", "needs-you"), item(2, "二", "in-progress"), item(3, "三", "waiting")],
      questions: [question({ id: "q2", itemNumber: 2 }), question({ id: "q-free" }), question({ id: "q-done", answered: true })],
    });
    expect([toggleOf(root)?.querySelector(".stack-toggle-label")?.textContent, toggleOf(root)?.getAttribute("data-attention")]).toEqual([
      "要確認 3 件",
      "true",
    ]);
  });

  it("th-stack-chip: チップを押すと一覧を開き、もう一度押すか Escape で畳む", () => {
    const { root, render } = mount();
    render({ items: [item(1, "一", "needs-you")] });
    const states: (readonly [string | null | undefined, boolean | undefined])[] = [];
    const record = (): void => {
      states.push([toggleOf(root)?.getAttribute("aria-expanded"), listHidden(root)]);
    };
    toggleOf(root)?.click();
    record();
    toggleOf(root)?.click();
    record();
    toggleOf(root)?.click();
    pressEscape();
    record();
    expect(states).toEqual([
      ["true", false],
      ["false", true],
      ["false", true],
    ]);
  });

  it("th-stack-chip: 畳んでいる間に item や質問が増えても開かず、チップの件数と強調だけが変わる", () => {
    const { root, render } = mount();
    render({ items: [item(1, "一", "in-progress")] });
    render({ items: [item(1, "一", "in-progress"), item(2, "二", "needs-you")], questions: [question({ id: "q1", itemNumber: 1 })] });
    expect({
      expanded: toggleOf(root)?.getAttribute("aria-expanded"),
      hidden: listHidden(root),
      label: toggleOf(root)?.querySelector(".stack-toggle-label")?.textContent,
      attention: toggleOf(root)?.getAttribute("data-attention"),
    }).toEqual({ expanded: "false", hidden: true, label: "要確認 2 件", attention: "true" });
  });

  it("th-stack-chip: 開いている間の再描画では開いたまま", () => {
    const { root, render } = mount();
    render({ items: [item(1, "一", "in-progress")] });
    toggleOf(root)?.click();
    render({ items: [item(1, "一", "in-progress"), item(2, "二", "planned")] });
    expect([toggleOf(root)?.getAttribute("aria-expanded"), listHidden(root)]).toEqual(["true", false]);
  });

  it("th-stack-chip: 表示するカードが無ければ、チップもスタックも DOM に置かず、次に現れた時は畳んだ状態から始める", () => {
    const { root, render } = mount();
    render({});
    const whenEmpty = root.querySelector('[data-ui="item-stack"]');
    render({ items: [item(1, "一", "in-progress")] });
    toggleOf(root)?.click();
    render({});
    const afterEmptied = root.querySelector('[data-ui="item-stack"]');
    render({ items: [item(2, "二", "in-progress")] });
    expect({ whenEmpty, afterEmptied, expanded: toggleOf(root)?.getAttribute("aria-expanded") }).toEqual({
      whenEmpty: null,
      afterEmptied: null,
      expanded: "false",
    });
  });

  it("th-stack-chip: 畳んで開き直しても、質問の書きかけが残る", () => {
    const { root, render } = mount();
    const questions = [question({ id: "q1", itemNumber: 1 })];
    render({ items: [item(1, "確認", "needs-you")], questions });
    toggleOf(root)?.click();
    typeInto(freeText(root, "q1"), "書きかけ");
    toggleOf(root)?.click();
    toggleOf(root)?.click();
    expect(freeText(root, "q1")?.value).toBe("書きかけ");
  });
});

const LONG_TEXT = "背景".repeat(80);

describe("長い質問文は畳んで出し、続きを読める", () => {
  it("th-question-long: 長い質問文は既定で畳み、「続きを読む」で全文を開き、「折りたたむ」で畳み直す", () => {
    const { root, render } = mount();
    render({ items: [item(1, "確認", "needs-you")], questions: [question({ id: "q1", itemNumber: 1, text: LONG_TEXT })] });
    const text = (): Element | null => root.querySelector('[data-question-id="q1"] .question-text');
    const more = (): HTMLButtonElement | null => root.querySelector<HTMLButtonElement>('[data-question-id="q1"] .question-more');
    const states: (readonly [string | null | undefined, string | null | undefined, string | null | undefined])[] = [];
    const record = (): void => {
      states.push([text()?.getAttribute("data-clamped"), more()?.getAttribute("aria-expanded"), more()?.textContent]);
    };
    record();
    more()?.click();
    record();
    more()?.click();
    record();
    expect(states).toEqual([
      ["true", "false", "続きを読む"],
      ["false", "true", "折りたたむ"],
      ["true", "false", "続きを読む"],
    ]);
    expect([text()?.textContent, more()?.type]).toEqual([LONG_TEXT, "button"]);
  });

  it("th-question-long: 4 行以上の質問文も畳む。短い質問文と回答済みの短い文には、続きを読むボタンを付けない", () => {
    const { root, render } = mount();
    render({
      questions: [
        question({ id: "q-lines", text: "一\n二\n三\n四" }),
        question({ id: "q-short" }),
        question({ id: "q-answered", answered: true }),
      ],
    });
    const clamped = (id: string): string | null | undefined => root.querySelector(`[data-question-id="${id}"] .question-text`)?.getAttribute("data-clamped");
    expect([clamped("q-lines"), clamped("q-short"), clamped("q-answered"), root.querySelectorAll(".question-more").length]).toEqual([
      "true",
      null,
      null,
      1,
    ]);
  });

  it("th-question-long: 回答済みの長い質問文も畳み、続きを読める", () => {
    const { root, render } = mount();
    render({ questions: [question({ id: "q1", text: LONG_TEXT, answered: true })] });
    root.querySelector<HTMLButtonElement>('[data-question-id="q1"] .question-more')?.click();
    expect(root.querySelector('[data-question-id="q1"] .question-text')?.getAttribute("data-clamped")).toBe("false");
  });
});

const STACK_MARK: (typeof ORCA_ONLY_UI)[number] = "item-stack";

const stubLayout = (size: { height: number }): void => {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    return DOMRect.fromRect({ height: this.getAttribute(UI_ATTRIBUTE) === STACK_MARK ? size.height : 0 });
  });
};

describe("item スタックの高さの通知", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const mountMeasured = () => {
    const root = document.createElement("div");
    document.body.replaceChildren(root);
    const heights: number[] = [];
    const stack = createItemStack(root, {
      answer: () => Promise.resolve(true),
      openOrca: () => undefined,
      canOpenOrca: true,
      onHeight: (px) => {
        heights.push(px);
      },
    });
    return { stack, heights };
  };

  const WITH_ITEM: OrcaData = { ...EMPTY_ORCA, items: [item(1, "一", "in-progress")] };

  it("th-stack-height: 出ている時に実際の高さを、未接続で外れた時と表示するカードが無くなった時に 0 を知らせる", () => {
    stubLayout({ height: 180 });
    const { stack, heights } = mountMeasured();
    stack.render(EMPTY_ORCA, "disconnected");
    stack.render(EMPTY_ORCA, "connected");
    stack.render(WITH_ITEM, "connected");
    stack.render(WITH_ITEM, "connected");
    stack.render(WITH_ITEM, "disconnected");
    stack.render(WITH_ITEM, "connected");
    stack.render(EMPTY_ORCA, "connected");
    expect(heights).toEqual([180, 0, 180, 0]);
  });

  it("th-stack-height: 畳んだ時はチップの高さ、開いた時は開いた高さを知らせる", () => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const expanded = this.querySelector('[data-ui="item-stack-toggle"]')?.getAttribute("aria-expanded") === "true";
      return DOMRect.fromRect({ height: this.getAttribute(UI_ATTRIBUTE) === STACK_MARK ? (expanded ? 260 : 32) : 0 });
    });
    const { stack, heights } = mountMeasured();
    stack.render(WITH_ITEM, "connected");
    const toggle = document.querySelector<HTMLButtonElement>('[data-ui="item-stack-toggle"]');
    toggle?.click();
    toggle?.click();
    expect(heights).toEqual([32, 260, 32]);
  });

  it("大きさの変化の通知でも、前と違う高さの時だけ知らせる", () => {
    const size = { height: 180 };
    stubLayout(size);
    const notify: (() => void)[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          notify.push(callback);
        }
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
    );
    const { stack, heights } = mountMeasured();
    stack.render(WITH_ITEM, "connected");
    size.height = 240;
    for (const callback of notify) callback();
    for (const callback of notify) callback();
    expect(heights).toEqual([180, 240]);
  });
});
