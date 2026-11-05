// 暗記クイズの共用エンジン（2026-11-05）。
// 各セットのページは <main id="quiz" data-set="data/xxx.json" data-store="toolsQuiz:xxx:v1"> を置いてこのファイルを読むだけ。
// 出し方は quiz2.html と同じ：間違えた問を多めに出し、正解が不正解より3回多くなった問は出さない（卒業）。
// 記録はこの端末の localStorage だけ。サーバーへは何も書かない（学習カードの回答履歴・期日を動かさない）。
(function () {
  "use strict";
  const GRADUATE = 3;
  const root = document.getElementById("quiz");
  const STORE = root.dataset.store;
  let questions = [];
  let examLinks = {};
  let counts = {};
  let current = null;
  let lastId = null;
  let includeGraduated = false;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function loadCounts() {
    try {
      const raw = localStorage.getItem(STORE);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (error) {
      return {};
    }
  }

  function saveCounts() {
    try {
      localStorage.setItem(STORE, JSON.stringify(counts));
    } catch (error) {
      // 保存できない環境（プライベートモードなど）でも、その場では解ける。
    }
  }

  function countOf(id) {
    const c = counts[id] || {};
    return { ok: Number(c.ok) || 0, ng: Number(c.ng) || 0 };
  }

  function graduated(id) {
    const c = countOf(id);
    return c.ok - c.ng >= GRADUATE;
  }

  function pick() {
    const pool = [];
    questions.forEach((q) => {
      if (!includeGraduated && graduated(q.id)) return;
      const c = countOf(q.id);
      const weight = Math.max(1, c.ng - c.ok + GRADUATE);
      for (let i = 0; i < weight; i += 1) pool.push(q);
    });
    if (!pool.length) return null;
    let next = pool[Math.floor(Math.random() * pool.length)];
    if (next.id === lastId && new Set(pool.map((q) => q.id)).size > 1) {
      const others = pool.filter((q) => q.id !== lastId);
      next = others[Math.floor(Math.random() * others.length)];
    }
    return next;
  }

  function refNode(ref) {
    const key = String(ref).replace(/肢.*$/, "").replace(/[（(].*$/, "");
    const url = examLinks[key];
    if (!url) return document.createTextNode(ref);
    const a = el("a", "", ref);
    a.href = url;
    a.target = "_blank";
    a.rel = "noreferrer";
    return a;
  }

  function renderStats() {
    const done = questions.filter((q) => graduated(q.id)).length;
    const stats = document.getElementById("quiz-stats");
    stats.textContent = `全${questions.length}問・卒業${done}問・残り${questions.length - done}問`;
  }

  function renderQuestion() {
    renderStats();
    const box = document.getElementById("quiz-card");
    box.textContent = "";
    current = pick();
    if (!current) {
      box.append(el("p", "quiz-done", "全部卒業しました。"));
      const again = el("button", "quiz-next", "卒業した問も出す");
      again.type = "button";
      again.addEventListener("click", () => {
        includeGraduated = true;
        renderQuestion();
      });
      box.append(again);
      return;
    }
    lastId = current.id;
    const c = countOf(current.id);
    const head = el("div", "quiz-head");
    if (current.tag) head.append(el("span", "quiz-tag", current.tag));
    head.append(el("span", "quiz-count", `正解${c.ok}回／不正解${c.ng}回`));
    box.append(head, el("p", "quiz-prompt", current.q));
    const choices = current.choices.map((text, index) => ({ text, correct: index === 0 }));
    if (!current.fixedOrder && Math.random() < 0.5) choices.reverse();
    const row = el("div", "quiz-choices");
    choices.forEach((choice, index) => {
      const button = el("button", "quiz-choice", choice.text);
      button.type = "button";
      button.dataset.key = String(index + 1);
      button.addEventListener("click", () => answer(choice, row, box));
      row.append(button);
    });
    box.append(row, el("p", "quiz-keys", "キー 1・2 でも答えられます。"));
  }

  function answer(choice, row, box) {
    if (row.dataset.answered) return;
    row.dataset.answered = "1";
    const c = countOf(current.id);
    if (choice.correct) c.ok += 1; else c.ng += 1;
    counts[current.id] = c;
    saveCounts();
    Array.from(row.children).forEach((button) => {
      button.disabled = true;
      if (button.textContent === current.choices[0]) button.classList.add("is-correct");
      else if (button.textContent === choice.text) button.classList.add("is-wrong");
    });
    const result = el("div", "quiz-result " + (choice.correct ? "ok" : "ng"));
    result.append(el("strong", "", choice.correct ? "正解" : "不正解"), document.createTextNode(`　答え：${current.choices[0]}`));
    box.append(result);
    if (current.memo) box.append(el("p", "quiz-memo", current.memo));
    const meta = el("p", "quiz-meta");
    if (current.law) meta.append(document.createTextNode(current.law));
    (current.refs || []).forEach((ref, index) => {
      meta.append(document.createTextNode(index === 0 ? (current.law ? "　出題：" : "出題：") : "・"));
      meta.append(refNode(ref));
    });
    if (meta.childNodes.length) box.append(meta);
    const next = el("button", "quiz-next", "次へ（Enter）");
    next.type = "button";
    next.addEventListener("click", renderQuestion);
    box.append(next);
    next.focus();
    renderStats();
  }

  function renderList() {
    const tbody = document.getElementById("quiz-list");
    tbody.textContent = "";
    questions.forEach((q) => {
      const tr = el("tr");
      tr.append(el("td", "", q.tag || ""), el("td", "", q.q), el("td", "quiz-list-answer", q.choices[0]), el("td", "", q.memo || ""));
      tbody.append(tr);
    });
  }

  document.addEventListener("keydown", (event) => {
    if (event.target && /INPUT|TEXTAREA|SELECT/.test(event.target.tagName)) return;
    const box = document.getElementById("quiz-card");
    if (event.key === "1" || event.key === "2") {
      const button = box.querySelector(`.quiz-choice[data-key="${event.key}"]:not(:disabled)`);
      if (button) button.click();
    } else if (event.key === "Enter") {
      const next = box.querySelector(".quiz-next");
      if (next && document.activeElement !== next) next.click();
    }
  });

  document.getElementById("quiz-reset").addEventListener("click", () => {
    if (!window.confirm("このセットの正解・不正解の回数を消します。よいですか？")) return;
    counts = {};
    saveCounts();
    includeGraduated = false;
    renderQuestion();
  });

  Promise.all([
    fetch(root.dataset.set).then((res) => res.json()),
    fetch("../simple-rules/exam-links.json").then((res) => res.json()).catch(() => ({})),
  ]).then(([data, links]) => {
    questions = data.questions;
    examLinks = links || {};
    counts = loadCounts();
    renderList();
    renderQuestion();
  }).catch((error) => {
    document.getElementById("quiz-card").textContent = "問題を読み込めませんでした：" + error;
  });
})();
