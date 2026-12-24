// 暗記クイズの共用エンジン（2026-11-05）。
// 各セットのページは <main id="quiz" data-set="data/xxx.json" data-store="toolsQuiz:xxx:v1"> を置いてこのファイルを読むだけ。
// 出し方は quiz2.html と同じ：答えたらその場で正誤を出し、次の問題をすぐ下に足す（「次へ」は押さない。数秒で1問のペース）。
// 間違えた問を多めに出し、正解が不正解より3回多くなった問は出さない（卒業）。
// URLの ?id= で、最初に出す問を指定できる（各問の左上のIDがそのリンク）。
// 問に news があれば、問題文のすぐ下に「ひとこと」を出す（2026-11-06、利用者の依頼。ピンとくる柔らかい一言で、答えが分かってもよい）。
// news にはカードと同じ装飾記法（**太字** ==黄色== !!赤!! %%青%% __下線__ @@薄く@@）が使える。HTMLは解釈しない。
// 問に detail があれば「詳細」ボタンを出し、事案と結論の理由をポップアップで見せる。
// 記録はこの端末の localStorage だけ。サーバーへは何も書かない（学習カードの回答履歴・期日を動かさない）。
(function () {
  "use strict";
  const GRADUATE = 3;
  const KEEP = 40;
  const root = document.getElementById("quiz");
  const STORE = root.dataset.store;
  const stream = document.getElementById("quiz-stream");
  let questions = [];
  let examLinks = {};
  let counts = {};
  let lastId = null;
  let includeGraduated = false;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  const MARKUP = /(\*\*[^*\n]+\*\*|__[^_\n]+__|==[^=\n]+==|!![^!\n]+!!|%%[^%\n]+%%|@@[^@\n]+@@)/g;
  const MARKUP_TAGS = { "**": ["strong", "mk-strong"], "__": ["span", "mk-underline"], "==": ["mark", "mk-mark"], "!!": ["span", "mk-warn"], "%%": ["span", "mk-key"], "@@": ["span", "mk-quiet"] };

  function appendRich(parent, text) {
    let last = 0;
    for (const m of String(text).matchAll(MARKUP)) {
      if (m.index > last) parent.append(document.createTextNode(text.slice(last, m.index)));
      const [tag, cls] = MARKUP_TAGS[m[0].slice(0, 2)];
      parent.append(el(tag, cls, m[0].slice(2, -2)));
      last = m.index + m[0].length;
    }
    if (last < text.length) parent.append(document.createTextNode(text.slice(last)));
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
    document.getElementById("quiz-stats").textContent = `全${questions.length}問・卒業${done}問・残り${questions.length - done}問`;
  }

  function answerText(q) {
    return q.label ? `${q.choices[0]}（${q.label}）` : q.choices[0];
  }

  function showDetail(q) {
    const dialog = document.getElementById("quiz-detail");
    document.getElementById("quiz-detail-title").textContent = q.q;
    const body = document.getElementById("quiz-detail-body");
    body.textContent = "";
    String(q.detail).split("\n").forEach((line) => {
      // 「令和3年問19」などを合格道場の問題ページへのリンクにする。
      const p = el("p");
      let last = 0;
      for (const m of line.matchAll(/(平成|令和)(元|\d+)年問(\d+)/g)) {
        if (!examLinks[m[0]]) continue;
        p.append(document.createTextNode(line.slice(last, m.index)), refNode(m[0]));
        last = m.index + m[0].length;
      }
      p.append(document.createTextNode(line.slice(last)));
      body.append(p);
    });
    body.append(el("p", "quiz-detail-answer", "答え：" + answerText(q)));
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
  }

  function addQuestion(forced) {
    renderStats();
    const q = forced || pick();
    if (!q) {
      const done = el("div", "qitem");
      done.append(el("p", "quiz-done", "全部卒業しました。"));
      const again = el("button", "quiz-again", "卒業した問も出す");
      again.type = "button";
      again.addEventListener("click", () => {
        includeGraduated = true;
        done.remove();
        addQuestion();
      });
      done.append(again);
      stream.append(done);
      return;
    }
    lastId = q.id;
    const c = countOf(q.id);
    const item = el("div", "qitem");
    const head = el("div", "quiz-head");
    const idLink = el("a", "quiz-id", q.id);
    idLink.href = "?id=" + encodeURIComponent(q.id);
    idLink.title = "この問題だけを最初に出すURL";
    const left = el("span");
    left.append(idLink);
    if (q.tag) left.append(el("span", "quiz-tag", q.tag));
    head.append(left);
    head.append(el("span", "quiz-count", `正解${c.ok}／不正解${c.ng}`));
    item.append(head, el("p", "quiz-prompt", q.q));
    if (q.news) {
      const news = el("p", "quiz-news");
      news.append(el("span", "quiz-news-label", "ひとこと"));
      appendRich(news, String(q.news));
      item.append(news);
    }
    const choices = q.choices.map((text, index) => ({ text, correct: index === 0 }));
    if (!q.fixedOrder && Math.random() < 0.5) choices.reverse();
    const row = el("div", "quiz-choices");
    choices.forEach((choice, index) => {
      const button = el("button", "quiz-choice", choice.text);
      button.type = "button";
      button.dataset.key = String(index + 1);
      button.addEventListener("click", () => answer(q, choice, row, item));
      row.append(button);
    });
    item.append(row);
    if (q.detail) {
      const detail = el("button", "quiz-detail-button", "詳細");
      detail.type = "button";
      detail.title = "事案と結論の理由（答えも出ます）";
      detail.addEventListener("click", () => showDetail(q));
      item.append(detail);
    }
    stream.append(item);
    while (stream.children.length > KEEP) stream.firstElementChild.remove();
    // 答えて足された問は、画面の上から3割くらいの所まで送る（下の端に出続けると読みにくい。2026-11-06、利用者の依頼）。
    // 最後の問でも上へ寄せられるよう、CSSで #quiz-stream の下に余白を置いている。最初の1問は動かさない。
    if (stream.children.length > 1) {
      const top = item.getBoundingClientRect().top + window.scrollY - window.innerHeight * 0.3;
      window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    }
  }

  function answer(q, choice, row, item) {
    if (row.dataset.answered) return;
    row.dataset.answered = "1";
    const c = countOf(q.id);
    if (choice.correct) c.ok += 1; else c.ng += 1;
    counts[q.id] = c;
    saveCounts();
    item.classList.add(choice.correct ? "is-ok" : "is-ng");
    Array.from(row.children).forEach((button) => {
      button.disabled = true;
      if (button.textContent === q.choices[0]) button.classList.add("is-correct");
      else if (button.textContent === choice.text) button.classList.add("is-wrong");
    });
    const result = el("p", "quiz-result");
    result.append(el("strong", "", choice.correct ? "正解 " : "不正解 "), document.createTextNode(answerText(q)));
    item.append(result);
    if (q.memo) item.append(el("p", "quiz-memo", q.memo));
    const meta = el("p", "quiz-meta");
    if (q.law) meta.append(document.createTextNode(q.law));
    (q.refs || []).forEach((ref, index) => {
      meta.append(document.createTextNode(index === 0 ? (q.law ? "　出題：" : "出題：") : "・"));
      meta.append(refNode(ref));
    });
    if (meta.childNodes.length) item.append(meta);
    addQuestion();
  }

  function renderList() {
    const tbody = document.getElementById("quiz-list");
    tbody.textContent = "";
    questions.forEach((q) => {
      const tr = el("tr");
      tr.append(el("td", "", q.tag || ""), el("td", "", q.q), el("td", "quiz-list-answer", answerText(q)), el("td", "", q.memo || ""));
      tbody.append(tr);
    });
  }

  // キー1・2で、いちばん下のまだ答えていない問に答える。
  document.addEventListener("keydown", (event) => {
    if (event.target && /INPUT|TEXTAREA|SELECT/.test(event.target.tagName)) return;
    if (document.getElementById("quiz-detail").open) return;
    if (event.key !== "1" && event.key !== "2") return;
    const rows = stream.querySelectorAll(".quiz-choices:not([data-answered])");
    const row = rows[rows.length - 1];
    const button = row && row.querySelector(`.quiz-choice[data-key="${event.key}"]`);
    if (button) button.click();
  });

  document.getElementById("quiz-detail-close").addEventListener("click", () => {
    const dialog = document.getElementById("quiz-detail");
    if (typeof dialog.close === "function") dialog.close();
    else dialog.removeAttribute("open");
  });

  // ポップアップの外側（背景）をクリック・タップしても閉じる（2026-11-05）。
  // 中の余白を押したときは閉じないよう、ダイアログの枠の外かどうかで判定する。
  document.getElementById("quiz-detail").addEventListener("click", (event) => {
    const dialog = event.currentTarget;
    const rect = dialog.getBoundingClientRect();
    const inside = event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
    if (!inside && typeof dialog.close === "function") dialog.close();
  });

  document.getElementById("quiz-reset").addEventListener("click", () => {
    if (!window.confirm("このセットの正解・不正解の回数を消します。よいですか？")) return;
    counts = {};
    saveCounts();
    includeGraduated = false;
    stream.textContent = "";
    addQuestion();
  });

  // URLに ?id=kr-13 のように問のIDを付けると、最初にその問を出す（卒業済みでも出す）。2問目からはふだんどおり。
  function questionFromUrl() {
    const id = (new URLSearchParams(location.search).get("id") || "").trim();
    if (!id) return null;
    const q = questions.find((item) => String(item.id) === id);
    if (!q) stream.append(el("p", "quiz-meta", `ID「${id}」の問は見つかりませんでした。ふだんどおり出題します。`));
    return q || null;
  }

  Promise.all([
    // 問題のデータはよく足すので、前に読んだ版が残っていても、変わっていないかを毎回確かめる。
    fetch(root.dataset.set, { cache: "no-cache" }).then((res) => res.json()),
    fetch("../simple-rules/exam-links.json").then((res) => res.json()).catch(() => ({})),
  ]).then(([data, links]) => {
    questions = data.questions;
    examLinks = links || {};
    counts = loadCounts();
    renderList();
    addQuestion(questionFromUrl());
  }).catch((error) => {
    stream.textContent = "問題を読み込めませんでした：" + error;
  });
})();
