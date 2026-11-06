// 記述の型を読む（2026-11-06）。questions.json を読んで描くだけで、サーバーへは何も書かない。
// 問題文・回答例・ポイントの正本は questions.json。過去問リンクは ../simple-rules/exam-links.json から引く。
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);

  function make(tag, attrs, children) {
    const node = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([key, value]) => {
      if (key === "className") node.className = value;
      else if (key === "text") node.textContent = value;
      else node.setAttribute(key, value);
    });
    (children || []).forEach((child) => {
      if (child == null) return;
      node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
    });
    return node;
  }

  // 文字装飾はカードと同じ記法（**太字** ==黄== !!赤!! __下線__ %%だれ%% @@根拠@@）。
  // 共通の text-marks.js が無いときは記法を外して素の文字で出す。
  // 本文の「令和3年問45」「平成18年問44」は、このページにある問ならページ内へ、無ければ合格道場の問題ページへのリンクにする
  // （2026-11-07に利用者が依頼）。リンクの外側だけに文字装飾をかける。
  const REF = /(平成|令和)(元|\d+)年問(\d+)/g;
  let pageIds = new Set();
  let examLinks = {};

  function refId(era, year, number) {
    return (era === "令和" ? "r" : "h") + (year === "元" ? "1" : year) + "-" + number;
  }

  function appendMarked(node, value) {
    if (!value) return;
    if (window.TextMarks) window.TextMarks.append(node, value);
    else node.appendChild(document.createTextNode(String(value).replace(/(\*\*|__|==|!!|%%|@@)(.+?)\1/g, "$2")));
  }

  function rich(tag, className, value) {
    const node = make(tag, { className });
    const text = String(value == null ? "" : value);
    let last = 0;
    for (const match of text.matchAll(REF)) {
      const id = refId(match[1], match[2], match[3]);
      const href = pageIds.has(id) ? "#" + id : examLinks[match[0]];
      if (!href) continue;
      appendMarked(node, text.slice(last, match.index));
      const link = make("a", { className: "ref", href, text: match[0] });
      if (!href.startsWith("#")) { link.target = "_blank"; link.rel = "noopener noreferrer"; }
      node.appendChild(link);
      last = match.index + match[0].length;
    }
    appendMarked(node, text.slice(last));
    return node;
  }

  async function getJson(url) {
    const response = await fetch(url, { cache: "no-cache" });
    if (!response.ok) throw new Error(url + " " + response.status);
    return response.json();
  }

  function answerText(question) {
    return question.answer.map((part) => part.text).join("");
  }

  function renderAnswer(question) {
    const line = make("p", { className: "answer-line" });
    question.answer.forEach((part) => {
      if (part.point) {
        line.appendChild(make("span", { className: "seg p" + part.point, title: "ポイント" + part.point }, [
          make("sup", { text: String(part.point) }), part.text
        ]));
      } else {
        line.appendChild(document.createTextNode(part.text));
      }
    });
    return make("div", { className: "answer" }, [
      make("p", { className: "label", text: "回答例（" + answerText(question).length + "字）" }),
      line
    ]);
  }

  // 問題はセリフで見せる（2026-11-06に利用者が依頼。認知の負荷を下げるため）。
  // who があればセリフ、無ければ地の文。話す人ごとに色を変え、同じ人は同じ色にする。
  // 答えに結びつく箇所には「← ここが〜」を付ける（2026-11-06に利用者が依頼）。
  // point があれば回答例・ポイントと同じ色と番号にする。
  function renderHints(line) {
    if (!line.hints || !line.hints.length) return null;
    return make("div", { className: "hints" }, line.hints.map((hint) => make("p", { className: "hint" + (hint.point ? " p" + hint.point : "") }, [
      hint.point ? make("span", { className: "num p" + hint.point, text: String(hint.point) }) : null,
      rich("span", "", "← " + hint.text)
    ])));
  }

  function renderStory(story) {
    const colors = new Map();
    const box = make("div", { className: "story" });
    story.forEach((line) => {
      if (!line.who) {
        box.appendChild(make("div", { className: "narration-row" }, [rich("p", "narration", line.text), renderHints(line)]));
        return;
      }
      if (!colors.has(line.who)) colors.set(line.who, colors.size % 4);
      const row = make("div", { className: "line" }, [
        make("span", { className: "who c" + colors.get(line.who), text: line.who }),
        make("div", { className: "bubble" }, [
          rich("span", "", "「" + line.text + "」"),
          line.note ? make("span", { className: "line-note", text: "→ " + line.note }) : null,
          renderHints(line)
        ])
      ]);
      box.appendChild(row);
    });
    return box;
  }

  function renderPoint(point, index) {
    const n = index + 1;
    return make("li", { className: "point p" + n }, [
      make("p", { className: "point-head" }, [
        make("span", { className: "num p" + n, text: String(n) }),
        make("b", { text: point.label }),
        make("span", { className: "write", text: "→ " + point.write })
      ]),
      make("p", { className: "row" }, [make("span", { className: "tag confuse", text: "迷いどころ" }), rich("span", "", point.confuse)]),
      make("p", { className: "row" }, [make("span", { className: "tag partial", text: "部分点ねらい" }), rich("span", "", point.partial)])
    ]);
  }

  function renderQuestion(question, links, cardSet) {
    const key = question.era + "問" + question.number;
    const head = make("div", { className: "q-head" }, [
      make("span", { className: "q-num", text: key }),
      make("span", { className: "subject s-" + (question.subject === "行政法" ? "gyosei" : "minpo"), text: question.subject }),
      make("span", { className: "pattern", text: "型：" + question.pattern }),
      links[key] ? make("a", { className: "exam-link", href: links[key], target: "_blank", rel: "noopener noreferrer", text: "過去問を開く ↗" }) : null
    ]);
    const asks = make("ol", { className: "asks" }, question.asks.map((ask) => rich("li", "", ask)));
    const cards = (question.cardIds || []).filter((id) => cardSet === null || cardSet.has(id));
    return make("article", { className: "question", id: question.id, "data-pw-answered": "1" }, [
      head,
      question.lawNote ? rich("p", "law-note", "⚖ 法改正：" + question.lawNote) : null,
      make("p", { className: "label", text: "どんな話？" }),
      renderStory(question.story),
      make("p", { className: "label", text: "聞かれていること（" + question.asks.length + "つ）" }),
      asks,
      renderAnswer(question),
      make("p", { className: "label", text: "ポイントごとに" }),
      make("ol", { className: "points" }, question.points.map(renderPoint)),
      make("div", { className: "advice" }, [make("b", { text: "この問題のアドバイス：" }), rich("span", "", question.advice)]),
      cards.length ? make("p", { className: "cards" }, [
        "関連カード：",
        ...cards.map((id) => make("a", { href: "../?cardId=" + encodeURIComponent(id) + "#study", text: id }))
      ]) : null
    ]);
  }

  function renderPatterns(questions) {
    const groups = new Map();
    questions.forEach((q) => {
      if (!groups.has(q.pattern)) groups.set(q.pattern, []);
      groups.get(q.pattern).push(q);
    });
    const list = make("ul", { className: "pattern-list" });
    groups.forEach((items, pattern) => {
      list.appendChild(make("li", {}, [
        make("b", { text: pattern }), "（" + items.length + "問）：",
        ...items.flatMap((q, i) => [i ? "、" : "", make("a", { href: "#" + q.id, text: q.era + "問" + q.number })])
      ]));
    });
    return list;
  }

  async function main() {
    const status = $("status");
    try {
      const [data, links] = await Promise.all([
        getJson("questions.json"),
        getJson("../simple-rules/exam-links.json").catch(() => ({}))
      ]);
      // カードIDが実在するかは tests/test_written_patterns.py が見ている（重いカードAPIは読まない）。
      const cardSet = null;
      const questions = data.questions || [];
      pageIds = new Set(questions.map((q) => q.id));
      examLinks = links || {};
      $("pattern-summary").replaceChildren(renderPatterns(questions));
      $("trends").replaceChildren(make("ul", {}, (data.trends || []).map((t) => rich("li", "", t))));
      // 傾向の欄は年と回数の数字が多く、「条件・期間」の下線がうるさいので外す（2026-11-07に利用者が依頼）。
      $("trends").querySelectorAll(".mk-underline").forEach((el) => el.replaceWith(document.createTextNode(el.textContent)));
      if (window.TextMarks) $("legend").replaceChildren(window.TextMarks.legend());
      $("questions").replaceChildren(...questions.map((q) => renderQuestion(q, links, cardSet)));
      status.textContent = "";
      if (location.hash) {
        const target = document.getElementById(location.hash.slice(1));
        if (target) target.scrollIntoView();
      }
    } catch (error) {
      status.textContent = "読み込めませんでした（" + error.message + "）。再読み込みしてください。";
    }
  }

  main();
})();
