(function () {
  "use strict";

  const STORAGE_KEY = "gyousei-lab:aiIdleWorkRead:v1";
  let report = null;
  let readMap = {};
  let lastAction = null;
  let undoTimer = null;

  document.addEventListener("DOMContentLoaded", init);

  function loadReadMap() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch (_error) {
      showStorageWarning();
      return {};
    }
  }

  function saveReadMap() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(readMap));
    } catch (_error) {
      showStorageWarning();
    }
  }

  function showStorageWarning() {
    const elNode = document.getElementById("storage-warn");
    if (elNode) elNode.hidden = false;
  }

  function isRead(id) {
    return Boolean(readMap[id]);
  }

  function setRead(id, checked) {
    if (checked) {
      readMap[id] = new Date().toISOString();
    } else {
      delete readMap[id];
    }
  }

  // AIが足したカードの日ごとのまとめ（cardIds を持つ項目）は、「確認した」ときのカードの一覧を覚えておく。
  // あとで同じ日にカードが増えたら、増えた分だけを「新しく N枚」として未確認に戻す（2026-12-12）。
  function newCardIds(item) {
    if (!item.cardIds) return [];
    const rec = readMap[item.id];
    const seen = new Set(rec && Array.isArray(rec.ids) ? rec.ids : []);
    return item.cardIds.filter((cardId) => !seen.has(cardId));
  }

  function isItemRead(item) {
    if (item.cardIds) return Boolean(readMap[item.id]) && newCardIds(item).length === 0;
    return isRead(item.id);
  }

  function markItem(item, checked) {
    if (!checked) {
      delete readMap[item.id];
    } else if (item.cardIds) {
      readMap[item.id] = { at: new Date().toISOString(), ids: item.cardIds.slice() };
    } else {
      readMap[item.id] = new Date().toISOString();
    }
  }

  function shortDate(dateStr) {
    if (!dateStr) return "";
    return dateStr.replace(/^\d{4}-/, "").replace(/-0?/g, "/").replace(/^0/, "");
  }

  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === undefined || v === null) continue;
        if (k === "className") {
          node.className = v;
        } else if (k.startsWith("on") && typeof v === "function") {
          node.addEventListener(k.slice(2).toLowerCase(), v);
        } else {
          node.setAttribute(k, String(v));
        }
      }
    }
    for (const child of children) {
      if (child === undefined || child === null || child === false) continue;
      if (typeof child === "string") {
        node.appendChild(document.createTextNode(child));
      } else {
        node.appendChild(child);
      }
    }
    return node;
  }

  function showUndo(id, title, prevChecked, prevRecord) {
    const toast = document.getElementById("undo-toast");
    const msg = document.getElementById("undo-msg");
    if (!toast || !msg) return;
    lastAction = { id, prevRecord };
    const clipped = title.length > 22 ? title.slice(0, 21) + "…" : title;
    msg.textContent = prevChecked ? `「${clipped}」を未確認に戻しました` : `「${clipped}」を確認済みにしました`;
    toast.hidden = false;
    if (undoTimer) window.clearTimeout(undoTimer);
    undoTimer = window.setTimeout(() => {
      toast.hidden = true;
      lastAction = null;
    }, 6000);
  }

  function makeCheckButton(item) {
    const id = item.id;
    const title = item.title;
    const checked = isItemRead(item);
    return el(
      "button",
      {
        type: "button",
        className: "check-btn",
        "aria-pressed": checked ? "true" : "false",
        "data-read-id": id,
        onClick: () => {
          const prev = isItemRead(item);
          const prevRecord = readMap[id];
          markItem(item, !prev);
          saveReadMap();
          renderAll();
          showUndo(id, title, prev, prevRecord);
        },
      },
      el("span", { className: "box", "aria-hidden": "true" }, checked ? "✓" : ""),
      el("span", null, checked ? "確認済み" : "確認した")
    );
  }

  function makeLinkRow(links) {
    if (!links || !links.length) return null;
    return el(
      "div",
      { className: "link-row" },
      ...links.map((lk) => el("a", { className: "link-chip", href: lk.href }, `${lk.label} →`))
    );
  }

  function makeGallery(groups, note) {
    if (!groups || !groups.length) return null;
    const box = el(
      "div",
      { className: "q-gallery" },
      ...groups.map((g) =>
        el(
          "div",
          { className: "q-gallery-group" },
          el("h4", null, g.label),
          el(
            "div",
            { className: "q-gallery-row" },
            ...(g.images || []).map((img) =>
              el(
                "figure",
                { className: "q-shot " + (img.kind === "sp" ? "sp" : "pc") },
                el("a", { href: img.src, target: "_blank", rel: "noopener" }, el("img", { src: img.src, alt: img.alt || g.label, loading: "lazy" })),
                img.caption ? el("figcaption", null, img.caption) : null
              )
            )
          )
        )
      )
    );
    if (note) box.appendChild(el("p", { className: "q-gallery-note" }, note));
    return box;
  }

  function makeDetailsBox(details, summaryText) {
    if (!details || !details.length) return null;
    const items = details.map((d) => {
      const commits = d.commits && d.commits.length ? ` [${d.commits.join(", ")}]` : "";
      const head = `${shortDate(d.date)} ${d.title}${commits}`;
      return el(
        "li",
        null,
        el("strong", null, head),
        d.body && d.body !== d.title ? el("div", null, d.body) : null
      );
    });
    return el(
      "details",
      { className: "more-box" },
      el("summary", null, summaryText || "くわしく見る"),
      el("ul", { className: "more-list" }, ...items)
    );
  }

  function setText(id, text) {
    const node = document.getElementById(id);
    if (node) node.textContent = text;
  }

  function renderStats() {
    const openQs = report.openQuestions || [];
    const highlights = report.highlights || [];
    const unreadQ = openQs.filter((q) => !isRead(q.id)).length;
    const unreadH = highlights.filter((h) => !isItemRead(h)).length;

    setText("hero-updated", report.latestDate ? `更新 ${shortDate(report.latestDate)}` : "");
    setText("stat-questions", unreadQ === 0 ? `0件（全${openQs.length}件確認済）` : `${unreadQ}件`);
    setText("stat-changes", unreadH === 0 ? "0件" : `${unreadH}件`);
    const activeList = (report.summary && report.summary.activeTasks) || [];
    setText("stat-active", activeList.length ? activeList.join("／") : "なし");

    const qPill = document.getElementById("questions-pill");
    if (qPill) {
      qPill.textContent = unreadQ === 0 ? "すべて確認済み" : `残り ${unreadQ}件`;
      qPill.className = "count-pill" + (unreadQ === 0 ? " all-done" : "");
    }
    const cPill = document.getElementById("changes-pill");
    if (cPill) {
      cPill.textContent = unreadH === 0 ? "すべて確認済み" : `残り ${unreadH}件`;
      cPill.className = "count-pill" + (unreadH === 0 ? " all-done" : "");
    }
  }

  function renderOpenQuestions() {
    const container = document.getElementById("questions-list");
    const allOpen = report.openQuestions || [];
    const visible = allOpen.filter((q) => !isRead(q.id)).concat(allOpen.filter((q) => isRead(q.id)));

    if (!visible.length) {
      container.replaceChildren(el("div", { className: "empty-msg done-msg" }, "いま返事が要る質問はありません。"));
      return;
    }

    const cards = visible.map((q) => {
      const read = isRead(q.id);
      const top = el(
        "div",
        { className: "item-top" },
        el(
          "div",
          { className: "item-main" },
          el(
            "h3",
            { className: "item-title" },
            q.date ? el("span", { className: "item-date" }, shortDate(q.date)) : null,
            q.title
          )
        ),
        makeCheckButton(q)
      );

      const children = [top];
      if (q.points && q.points.length) {
        children.push(el("ul", { className: "q-points" }, ...q.points.map((pt) => el("li", null, pt))));
      }
      if (q.options && q.options.length) {
        children.push(
          el(
            "div",
            { className: "q-options" },
            el("span", { className: "q-opt-label" }, "選択肢："),
            ...q.options.map((opt) => el("span", { className: "q-opt-chip" }, opt))
          )
        );
      }
      const gallery = makeGallery(q.gallery, q.galleryNote);
      if (gallery) children.push(gallery);
      const links = makeLinkRow(q.links);
      if (links) children.push(links);
      if (q.detail) {
        children.push(
          el(
            "details",
            { className: "more-box" },
            el("summary", null, "もとのメモを見る"),
            el("ul", { className: "more-list" }, el("li", null, q.detail))
          )
        );
      }
      return el("article", { className: "item-card question-card" + (read ? " is-read" : "") }, ...children);
    });
    container.replaceChildren(...cards);
  }

  function renderHighlights() {
    const container = document.getElementById("highlights-list");
    const allItems = report.highlights || [];
    const unread = allItems.filter((h) => !isItemRead(h));
    const read = allItems.filter((h) => isItemRead(h));

    const readBox = document.getElementById("read-box");
    if (readBox) readBox.hidden = read.length === 0;
    setText("read-summary", `確認済み（${read.length}件）`);
    const readList = document.getElementById("read-list");
    if (readList) readList.replaceChildren(...read.map(makeHighlightCard));

    if (!unread.length) {
      container.replaceChildren(el("div", { className: "empty-msg done-msg" }, "いま確認してほしいことはありません。"));
      return;
    }
    container.replaceChildren(...unread.map(makeHighlightCard));
  }

  function makeHighlightCard(h) {
    const read = isItemRead(h);
    const fresh = h.cardIds && readMap[h.id] ? newCardIds(h) : [];
    const title = fresh.length ? `${h.title}（前に確認したあと、新しく${fresh.length}枚）` : h.title;
    const links = fresh.length
      ? [{ label: `新しい${fresh.length}枚を開く`, href: "../?cardIds=" + fresh.join(",") + "#study" }].concat(h.links || [])
      : h.links;
    const top = el(
      "div",
      { className: "item-top" },
      el(
        "div",
        { className: "item-main" },
        el(
          "h3",
          { className: "item-title" },
          h.date ? el("span", { className: "item-date" }, shortDate(h.date)) : null,
          title
        ),
        h.summary ? el("p", { className: "item-summary" }, h.summary) : null
      ),
      makeCheckButton(h)
    );

    const children = [top];
    const linkRow = makeLinkRow(links);
    if (linkRow) children.push(linkRow);
    const detailsBox = makeDetailsBox(h.details, "くわしく見る");
    if (detailsBox) children.push(detailsBox);
    return el("article", { className: "item-card change-card" + (read ? " is-read" : "") }, ...children);
  }

  function statusClass(status) {
    switch (status) {
      case "済":
        return "status-badge status-done";
      case "一部済":
        return "status-badge status-partial";
      case "作業中":
        return "status-badge status-active";
      case "案作成済":
        return "status-badge status-proposal";
      case "停止":
        return "status-badge status-stopped";
      default:
        return "status-badge status-todo";
    }
  }

  function renderFolded() {
    const resolved = report.resolvedQuestions || [];
    setText("resolved-summary", `回答済みの質問（${resolved.length}件）`);
    const resolvedList = document.getElementById("resolved-list");
    if (resolvedList) {
      resolvedList.replaceChildren(
        ...resolved.map((r) =>
          el(
            "li",
            null,
            el("span", { className: "done-tag" }, r.decidedAt ? `${shortDate(r.decidedAt)} 決定` : "決定済"),
            el("strong", null, r.title),
            el("div", null, r.decision),
            makeLinkRow(r.links)
          )
        )
      );
    }

    const sessions = report.sessions || [];
    setText("sessions-summary", `作業の記録（確認不要・${sessions.length}回分。くわしくは docs/ai-idle-work/LOG.md）`);
    const sessionsList = document.getElementById("sessions-list");
    if (sessionsList) {
      sessionsList.replaceChildren(
        ...sessions.map((ss) =>
          el(
            "li",
            null,
            ss.date ? el("span", { className: "item-date" }, shortDate(ss.date)) : null,
            el("strong", null, ss.title)
          )
        )
      );
    }

    const tasks = report.tasks || [];
    const doneCount = tasks.filter((t) => t.status === "済").length;
    setText("tasks-summary", `作業一覧（完了 ${doneCount} / ${tasks.length}件）`);
    const tbody = document.getElementById("tasks-body");
    if (tbody) {
      tbody.replaceChildren(
        ...tasks.map((t) =>
          el(
            "tr",
            null,
            el("td", { className: "code" }, t.code),
            el("td", null, el("span", { className: statusClass(t.status) }, t.status)),
            el("td", null, t.name)
          )
        )
      );
    }
  }

  function renderAll() {
    if (!report) return;
    renderStats();
    renderOpenQuestions();
    renderHighlights();
    renderFolded();
  }

  function bindToolbar() {
    const undoBtn = document.getElementById("undo-btn");
    if (undoBtn) {
      undoBtn.addEventListener("click", () => {
        if (!lastAction) return;
        if (lastAction.prevRecord === undefined) delete readMap[lastAction.id];
        else readMap[lastAction.id] = lastAction.prevRecord;
        saveReadMap();
        const toast = document.getElementById("undo-toast");
        if (toast) toast.hidden = true;
        lastAction = null;
        renderAll();
      });
    }
  }

  async function init() {
    readMap = loadReadMap();
    bindToolbar();
    try {
      const response = await fetch("report.json", { cache: "no-store" });
      if (!response.ok) throw new Error("report.json HTTP " + response.status);
      report = await response.json();
      renderAll();
    } catch (error) {
      const errBox = document.getElementById("load-error");
      if (errBox) {
        errBox.hidden = false;
        errBox.textContent = "まとめデータ（report.json）を読み込めませんでした。";
      }
      console.warn(error);
    }
  }
}());
