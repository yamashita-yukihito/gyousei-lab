(function () {
  "use strict";

  // 「判例の言い回し」。正本は content.md。このページは何も書き込まない。
  const FIELD = /^\s*(?:-\s+)?(言い回し|判例|重さ|意味|ひっかけ|過去問|カード)\s*::\s*(.*)$/;
  const EXAM = /^((?:平成|令和)(?:元|\d+)年)度?問(\d+)(?:肢([^○×]+))?([○×])?$/;
  const ALL = "all";

  function parse(text) {
    const groups = [];
    let group = null;
    let item = null;
    text.replace(/<!--[\s\S]*?-->/g, "").split("\n").forEach((line) => {
      const head = line.match(/^##\s+(.+)$/);
      if (head) {
        group = { name: head[1].trim(), items: [] };
        groups.push(group);
        item = null;
        return;
      }
      const field = line.match(FIELD);
      if (!field || !group) return;
      if (field[1] === "言い回し") {
        item = {};
        group.items.push(item);
      }
      if (item) item[field[1]] = field[2].trim();
    });
    return groups;
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function paragraphs(box, value) {
    String(value || "").split("\\n").forEach((part) => {
      const p = el("p");
      TextMarks.append(p, part);
      box.append(p);
    });
  }

  function examChips(value, links) {
    const wrap = el("div", "exam-list");
    String(value || "").split(/\s+/).filter(Boolean).forEach((token) => {
      const found = EXAM.exec(token);
      const url = found ? links[found[1] + "問" + found[2]] : null;
      const chip = el(url ? "a" : "span", "exam-chip");
      chip.append(found ? found[1] + "問" + found[2] + (found[3] ? "肢" + found[3] : "") : token);
      if (found && found[4]) chip.append(el("span", found[4] === "○" ? "ok" : "ng", found[4]));
      if (url) {
        chip.href = url;
        chip.target = "_blank";
        chip.rel = "noopener";
      }
      wrap.append(chip);
    });
    return wrap;
  }

  function studyUrl(ids) {
    return "../?cardIds=" + ids.map(encodeURIComponent).join(",") + "&from=memo#study";
  }

  function cardBlock(value, titles) {
    const ids = String(value || "").split(/\s+/).filter(Boolean);
    if (!ids.length) return null;
    const box = el("div", "card-block");
    box.append(el("span", "part-label", "関連カード"));
    const list = el("ul", "card-list");
    ids.forEach((id) => {
      const row = el("li");
      const link = el("a", "", titles.get(id) || id);
      link.href = studyUrl([id]);
      row.append(link);
      list.append(row);
    });
    box.append(list);
    if (ids.length > 1) {
      const all = el("a", "solve-all", "この" + ids.length + "枚をまとめて解く →");
      all.href = studyUrl(ids);
      box.append(all);
    }
    return box;
  }

  function renderPhrase(item, links, titles) {
    const card = el("article", "phrase");
    const quote = el("blockquote");
    quote.textContent = "「" + item["言い回し"].replace(/^「|」$/g, "") + "」";
    card.append(quote);
    if (item["判例"]) card.append(el("p", "case-line", "判例：" + item["判例"]));
    if (item["重さ"]) card.append(el("span", "weight", item["重さ"]));
    if (item["意味"]) {
      const part = el("div", "part");
      part.append(el("span", "part-label", "どう読むか"));
      paragraphs(part, item["意味"]);
      card.append(part);
    }
    if (item["ひっかけ"]) {
      const part = el("div", "part trap");
      part.append(el("span", "part-label", "過去問での誤りの作り方"));
      paragraphs(part, item["ひっかけ"]);
      card.append(part);
    }
    if (item["過去問"]) card.append(examChips(item["過去問"], links));
    const cards = cardBlock(item["カード"], titles);
    if (cards) card.append(cards);
    return card;
  }

  function applyFilter(name) {
    document.querySelectorAll(".phrase-group").forEach((group) => {
      group.hidden = name !== ALL && group.dataset.subject !== name;
    });
    document.querySelectorAll(".filter-button").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.subject === name));
    });
  }

  function render(groups, links, titles) {
    const root = document.getElementById("phrase-list");
    const bar = document.getElementById("subject-filter");
    root.replaceChildren();
    bar.replaceChildren();
    let total = 0;
    [{ name: ALL }].concat(groups).forEach((group) => {
      const button = el("button", "filter-button", group.name === ALL ? "すべて" : group.name);
      button.type = "button";
      button.dataset.subject = group.name;
      button.addEventListener("click", () => applyFilter(group.name));
      bar.append(button);
    });
    groups.forEach((group) => {
      total += group.items.length;
      const section = el("section", "phrase-group");
      section.dataset.subject = group.name;
      section.append(el("h3", "", group.name + "（" + group.items.length + "）"));
      const list = el("div", "phrase-list");
      group.items.forEach((item) => list.append(renderPhrase(item, links, titles)));
      section.append(list);
      root.append(section);
    });
    document.getElementById("phrase-count").textContent = String(total);
    applyFilter(ALL);
  }

  function load(path, read) {
    // 毎回サーバーに確かめてから使う（no-cache）。本文を直すだけなら、版は上げなくてよい
    return fetch(path, { cache: "no-cache" }).then((res) => {
      if (!res.ok) throw new Error(path + ": HTTP " + res.status);
      return read(res);
    });
  }

  Promise.all([
    load("content.md", (res) => res.text()),
    load("../simple-rules/exam-links.json", (res) => res.json()),
    // カード名が取れなくても、本文とリンクは出す（名前の代わりにカードIDを出す）。
    load("../api/cards", (res) => res.json()).catch(() => null),
  ]).then(([text, links, cards]) => {
    const titles = new Map(((cards && cards.explanationCards) || []).map((card) => [card.id, card.subtopic || card.id]));
    render(parse(text), links, titles);
    document.getElementById("subject-filter").after(TextMarks.legend());
  }).catch((error) => {
    const message = document.getElementById("load-error");
    message.hidden = false;
    message.textContent = "内容を読み込めませんでした（" + error.message + "）。";
  });
})();
