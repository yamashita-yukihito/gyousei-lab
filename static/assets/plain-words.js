// 読みのたすけ（2026-11-05に利用者が依頼）。ラボ全体で共通の1本。
// ① 難しい語に点線を付け、マウスを乗せている間だけ（スマホはタップで）やさしい言い換えを出す。
// ② 回答した後だけ、過去問で狙われる言い回し（別の条文の定義の写し・入れ替えの定番）に赤い印を付ける。
// 辞書は同じフォルダの plain-words.json だけに持つ。ページの文章は書き換えず、表示のときに印を付ける。
// ページは描画した後のDOMを見張るだけなので、各ページの描画コードは変えなくてよい。
// 回答済みの目印は data-pw-answered（または ANSWERED に並べたクラス）。各ページが回答したとき・答えを先に表示しているときに付ける。
// 理由は static/reading-schema/（スキーマ理論・トップダウン処理）。
(function (root) {
  "use strict";

  // 回答前に型の印を出すと○×の手がかりになるので、この目印の中だけに出す。
  const ANSWERED = "[data-pw-answered], .qitem.is-ok, .qitem.is-ng, .question.answer-true, .question.answer-false";
  // 同じ語はこの範囲ごとに最初の1回だけ印を付ける（画面がうるさくならないように）。
  const SCOPE = "[data-pw-scope], .qitem, .question, article, section, dialog, details, main, body";
  // 語を探すのは同じ段落の中だけ（段落をまたいだ語を拾わない）。
  const BLOCK = "p, li, td, th, dd, dt, div, blockquote, figcaption, h4, h5, h6, article, section, details, dialog, main, body";
  // 押せる部品・見出し・入力欄・コードの中には付けない。
  const SKIP = ".study-subtopic, a, button, input, textarea, select, option, label, code, pre, script, style, noscript, svg, h1, h2, h3, nav, summary, title, [contenteditable], [data-pw-skip], #pw-pop, .markup-legend";

  function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  // 辞書の項目を1本の正規表現にまとめる。長い語を先にして、「原告」より「原告適格」を拾う。
  function compile(entries) {
    const words = [];
    (entries || []).forEach((entry, index) => {
      (Array.isArray(entry.w) ? entry.w : [entry.w]).forEach((word) => { if (word) words.push({ word, index }); });
    });
    words.sort((a, b) => b.word.length - a.word.length);
    const indexOf = new Map(words.map((item) => [item.word, item.index]));
    const pattern = words.length ? new RegExp(words.map((item) => escapeRegExp(item.word)).join("|"), "g") : null;
    return { pattern, indexOf, entries: entries || [] };
  }

  // 素の文字列から [{start, end, index}] を返す。DOMを使わないのでテストできる。
  function findAll(text, compiled) {
    const found = [];
    if (!compiled.pattern) return found;
    compiled.pattern.lastIndex = 0;
    for (const match of String(text).matchAll(compiled.pattern)) {
      found.push({ start: match.index, end: match.index + match[0].length, index: compiled.indexOf.get(match[0]) });
    }
    return found;
  }

  const api = { compile, findAll, ANSWERED };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.PlainWords = api;
  if (typeof document === "undefined") return;

  const script = document.currentScript;
  const base = script ? new URL(".", script.src).href : "";
  const version = script ? (new URL(script.src).searchParams.get("v") || "") : "";
  let terms = null;
  let patterns = null;
  let observer = null;
  const pending = new Set();
  let scheduled = false;

  function addStyle() {
    const style = document.createElement("style");
    style.textContent = [
      "pw-mark { display: inline; }",
      ".pw-term { text-decoration-line: underline; text-decoration-style: dotted; text-decoration-color: rgba(31,107,90,.8); text-decoration-thickness: 1.5px; text-underline-offset: 3px; cursor: help; }",
      ".pw-term:hover { background: rgba(255,214,102,.35); }",
      // カードの「壊された箇所」（薄い赤の背景）と見分けられるよう、背景は塗らず赤い下線だけにする。
      ".pw-pattern { box-shadow: inset 0 -2.5px 0 rgba(192,57,43,.85); cursor: help; }",
      "#pw-pop { position: fixed; z-index: 2147483000; max-width: min(340px, calc(100vw - 32px)); padding: 8px 12px; border-radius: 10px; background: #183a34; color: #f2f7f4; font-size: 14px; line-height: 1.6; text-align: left; box-shadow: 0 6px 20px rgba(0,0,0,.28); pointer-events: none; }",
      "#pw-pop b { display: block; font-size: 12px; font-weight: 700; opacity: .8; }",
      "#pw-pop .pw-pop-pattern { color: #ffd2c9; }",
      "@media print { #pw-pop { display: none; } }",
    ].join("\n");
    document.head.appendChild(style);
  }

  // 範囲（SCOPE）の中の文字を、段落（BLOCK）ごとに [{node, start}] の並びにする。
  function groupsOf(scope) {
    const groups = new Map();
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const parent = node.parentElement;
      if (!parent || !node.nodeValue || parent.closest(SKIP)) continue;
      if (parent.closest(SCOPE) !== scope) continue;
      const block = parent.closest(BLOCK) || scope;
      if (!groups.has(block)) groups.set(block, []);
      groups.get(block).push(node);
    }
    return [...groups.values()];
  }

  // 文字の範囲 [start, end) を、複数の文字ノードにまたがっていても span で包む。
  function wrapRange(nodes, offsets, start, end, make) {
    for (let i = nodes.length - 1; i >= 0; i -= 1) {
      const node = nodes[i];
      const nodeStart = offsets[i];
      const nodeEnd = nodeStart + node.nodeValue.length;
      if (nodeEnd <= start || nodeStart >= end) continue;
      const localStart = Math.max(0, start - nodeStart);
      const localEnd = Math.min(node.nodeValue.length, end - nodeStart);
      let middle = node;
      if (localEnd < middle.nodeValue.length) middle.splitText(localEnd);
      if (localStart > 0) middle = middle.splitText(localStart);
      const span = make();
      middle.parentNode.insertBefore(span, middle);
      span.appendChild(middle);
    }
  }

  function markScope(scope, compiled, className, onlyAnswered) {
    if (!compiled || !compiled.pattern) return;
    const done = new Set();
    // 隠れている所（前のカードの解説など）に残った印は数えない。数えると、新しく出た問題文に印が付かない。
    scope.querySelectorAll("." + className).forEach((span) => {
      if (span.closest(SCOPE) === scope && !span.closest("[hidden]")) done.add(span.dataset.pwIndex);
    });
    groupsOf(scope).forEach((nodes) => {
      const usable = nodes.filter((node) => !onlyAnswered || node.parentElement.closest(ANSWERED));
      if (!usable.length) return;
      const offsets = [];
      let text = "";
      usable.forEach((node) => { offsets.push(text.length); text += node.nodeValue; });
      const chosen = [];
      findAll(text, compiled).forEach((hit) => {
        const key = String(hit.index);
        if (done.has(key)) return;
        // すでに同じ種類の印の中にある文字には付けない。
        const inside = usable.some((node, i) => offsets[i] < hit.end && offsets[i] + node.nodeValue.length > hit.start && node.parentElement.closest("." + className));
        if (inside) return;
        done.add(key);
        chosen.push(hit);
      });
      // 後ろから包むと、前の位置がずれない。
      chosen.reverse().forEach((hit) => {
        wrapRange(usable, offsets, hit.start, hit.end, () => {
          // span だと、ページ側の「○○ span { display: block }」に巻き込まれて改行される（演習D案の goal-box で起きた）。
          // 独自のタグにして、ページのCSSから当たらないようにする。
          const span = document.createElement("pw-mark");
          span.className = className;
          span.dataset.pwIndex = String(hit.index);
          span.tabIndex = 0;
          return span;
        });
      });
    });
  }

  function unmarkPatterns(rootNode) {
    rootNode.querySelectorAll(".pw-pattern").forEach((span) => {
      const parent = span.parentNode;
      while (span.firstChild) parent.insertBefore(span.firstChild, span);
      parent.removeChild(span);
      parent.normalize();
    });
  }

  function scopesWithin(node) {
    const element = node.nodeType === 1 ? node : node.parentElement;
    if (!element || element.closest("#pw-pop")) return [];
    const list = [];
    const own = element.closest(SCOPE);
    if (own) list.push(own);
    if (node.nodeType === 1) element.querySelectorAll(SCOPE).forEach((scope) => list.push(scope));
    return list;
  }

  function process() {
    scheduled = false;
    const scopes = [...pending];
    pending.clear();
    scopes.forEach((scope) => {
      if (!scope.isConnected) return;
      markScope(scope, terms, "pw-term", false);
      markScope(scope, patterns, "pw-pattern", true);
    });
    // 自分で付けた印による変化は見張らない。
    if (observer) observer.takeRecords();
  }

  function schedule(scope) {
    pending.add(scope);
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(process);
  }

  function watch() {
    observer = new MutationObserver((records) => {
      records.forEach((record) => {
        if (record.type === "attributes") {
          const target = record.target;
          if (target.matches(ANSWERED)) scopesWithin(target).forEach(schedule);
          else if (target.querySelector(".pw-pattern") && !target.closest(ANSWERED)) {
            // 回答前に戻った（次の問題・答えの表示を切った）ら、型の印を外す。
            unmarkPatterns(target);
          }
          return;
        }
        if (record.type === "characterData") { scopesWithin(record.target).forEach(schedule); return; }
        record.addedNodes.forEach((node) => scopesWithin(node).forEach(schedule));
      });
      observer.takeRecords();
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["class", "data-pw-answered"] });
  }

  // ポップアップ。PCはマウスを乗せている間だけ、スマホはタップで出して外側のタップで消す。
  let pop = null;
  let owner = null;

  function showPop(target) {
    const pattern = target.classList.contains("pw-pattern");
    const entry = (pattern ? patterns : terms).entries[Number(target.dataset.pwIndex)];
    if (!entry) return;
    if (!pop) {
      pop = document.createElement("div");
      pop.id = "pw-pop";
      pop.setAttribute("role", "tooltip");
      document.body.appendChild(pop);
    }
    pop.textContent = "";
    const head = document.createElement("b");
    head.textContent = pattern ? "よく狙われる言い回し" : "やさしく言うと";
    if (pattern) head.className = "pw-pop-pattern";
    pop.append(head, document.createTextNode(pattern ? entry.note : entry.plain));
    pop.hidden = false;
    const rect = target.getBoundingClientRect();
    const width = pop.offsetWidth;
    const height = pop.offsetHeight;
    const left = Math.min(Math.max(16, rect.left), window.innerWidth - width - 16);
    let top = rect.bottom + 6;
    if (top + height > window.innerHeight - 8) top = Math.max(8, rect.top - height - 6);
    pop.style.left = left + "px";
    pop.style.top = top + "px";
    owner = target;
  }

  function hidePop() {
    if (pop) pop.hidden = true;
    owner = null;
  }

  function targetOf(event) {
    const element = event.target && event.target.nodeType === 1 ? event.target : event.target && event.target.parentElement;
    // 型の印が語の印の中にあるときは、内側（型）を優先する。
    return element ? element.closest(".pw-pattern, .pw-term") : null;
  }

  function bindPopup() {
    document.addEventListener("pointerover", (event) => {
      const target = targetOf(event);
      if (target && event.pointerType === "mouse") showPop(target);
    });
    document.addEventListener("pointerout", (event) => {
      const target = targetOf(event);
      if (target && event.pointerType === "mouse" && !(event.relatedTarget && target.contains(event.relatedTarget))) hidePop();
    });
    document.addEventListener("click", (event) => {
      const target = targetOf(event);
      if (target && event.pointerType === "mouse") return;
      if (target) { if (owner === target) hidePop(); else showPop(target); return; }
      hidePop();
    });
    document.addEventListener("keydown", (event) => {
      const target = targetOf(event);
      if (target && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        if (owner === target) hidePop(); else showPop(target);
      }
      if (event.key === "Escape") hidePop();
    });
    document.addEventListener("focusout", (event) => { if (targetOf(event)) hidePop(); });
    window.addEventListener("scroll", hidePop, { passive: true, capture: true });
    window.addEventListener("resize", hidePop);
  }

  function start() {
    fetch(base + "plain-words.json" + (version ? "?v=" + encodeURIComponent(version) : ""))
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!data) return;
        terms = compile(data.terms);
        patterns = compile(data.patterns);
        addStyle();
        bindPopup();
        watch();
        schedule(document.body);
        document.body.querySelectorAll(SCOPE).forEach(schedule);
      })
      .catch(() => {});
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})(typeof window !== "undefined" ? window : globalThis);
