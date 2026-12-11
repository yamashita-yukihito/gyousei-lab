(function () {
  "use strict";

  const STORAGE_KEY = "gyousei-lab:aiIdleWorkRead:v1";
  let report = null;
  let readMap = {};
  let currentFilter = "unread";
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

  function showUndo(id, title, prevChecked) {
    const toast = document.getElementById("undo-toast");
    const msg = document.getElementById("undo-msg");
    if (!toast || !msg) return;
    lastAction = { id, prevChecked };
    const clipped = title.length > 22 ? title.slice(0, 21) + "…" : title;
    msg.textContent = prevChecked ? `「${clipped}」を未確認に戻しました` : `「${clipped}」を確認済みにしました`;
    toast.hidden = false;
    if (undoTimer) window.clearTimeout(undoTimer);
    undoTimer = window.setTimeout(() => {
      toast.hidden = true;
      lastAction = null;
    }, 6000);
  }

  function makeCheckButton(id, title) {
    const checked = isRead(id);
    return el(
      "button",
      {
        type: "button",
        className: "check-btn",
        "aria-pressed": checked ? "true" : "false",
        "data-read-id": id,
        onClick: () => {
          const prev = isRead(id);
          setRead(id, !prev);
          saveReadMap();
          renderAll();
          showUndo(id, title, prev);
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

  function matchesFilter(id) {
    if (currentFilter === "unread") return !isRead(id);
    if (currentFilter === "read") return isRead(id);
    return true;
  }

  function setText(id, text) {
    const node = document.getElementById(id);
    if (node) node.textContent = text;
  }

  function renderStats() {
    const openQs = report.openQuestions || [];
    const highlights = report.highlights || [];
    const unreadQ = openQs.filter((q) => !isRead(q.id)).length;
    const unreadH = highlights.filter((h) => !isRead(h.id)).length;

    setText("hero-updated", report.latestDate ? `更新 ${shortDate(report.latestDate)}` : "");
    setText("stat-questions", unreadQ === 0 ? `0件（全${openQs.length}件確認済）` : `${unreadQ}件`);
    setText("stat-changes", unreadH === 0 ? `0件（全${highlights.length}件確認済）` : `${unreadH} / ${highlights.length}件`);
    const activeList = (report.summary && report.summary.activeTasks) || [];
    setText("stat-active", activeList.length ? activeList.join("／") : "なし");

    const qPill = document.getElementById("questions-pill");
    if (qPill) {
      qPill.textContent = unreadQ === 0 ? "すべて確認済み" : `残り ${unreadQ}件`;
      qPill.className = "count-pill" + (unreadQ === 0 ? " all-done" : "");
    }
    const cPill = document.getElementById("changes-pill");
    if (cPill) {
      cPill.textContent = unreadH === 0 ? "すべて確認済み" : `未確認 ${unreadH}件`;
      cPill.className = "count-pill" + (unreadH === 0 ? " all-done" : "");
    }
  }

  function renderOpenQuestions() {
    const container = document.getElementById("questions-list");
    const allOpen = report.openQuestions || [];
    const visible = allOpen.filter((q) => matchesFilter(q.id));

    if (!visible.length) {
      const isAllDone = currentFilter === "unread" && allOpen.length > 0;
      const msg =
        allOpen.length === 0
          ? "いま返事が要る質問はありません。"
          : currentFilter === "unread"
            ? "返事が要る質問はすべて確認済みです。"
            : "確認済みの質問はまだありません。";
      container.replaceChildren(
        el("div", { className: "empty-msg" + (isAllDone || allOpen.length === 0 ? " done-msg" : "") }, msg)
      );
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
        makeCheckButton(q.id, q.title)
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
    const visible = allItems.filter((h) => matchesFilter(h.id));

    if (!visible.length) {
      const isAllDone = currentFilter === "unread" && allItems.length > 0;
      const msg =
        currentFilter === "unread"
          ? "未確認の変更はありません。すべて確認済みです。"
          : currentFilter === "read"
            ? "確認済みの変更はまだありません。"
            : "変更の記録がありません。";
      container.replaceChildren(
        el("div", { className: "empty-msg" + (isAllDone ? " done-msg" : "") }, msg)
      );
      return;
    }

    const cards = visible.map((h) => {
      const read = isRead(h.id);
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
            h.title
          ),
          h.summary ? el("p", { className: "item-summary" }, h.summary) : null
        ),
        makeCheckButton(h.id, h.title)
      );

      const children = [top];
      const links = makeLinkRow(h.links);
      if (links) children.push(links);
      const detailsBox = makeDetailsBox(h.details, "くわしく見る");
      if (detailsBox) children.push(detailsBox);
      return el("article", { className: "item-card change-card" + (read ? " is-read" : "") }, ...children);
    });
    container.replaceChildren(...cards);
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
            el("div", null, r.decision)
          )
        )
      );
    }

    const minors = report.minorChanges || [];
    setText("minor-summary", `裏方の整備・対象外の確認（確認不要・${minors.length}件）`);
    const minorList = document.getElementById("minor-list");
    if (minorList) {
      minorList.replaceChildren(
        ...minors.map((m) =>
          el(
            "li",
            null,
            m.date ? el("span", { className: "item-date" }, shortDate(m.date)) : null,
            el("strong", null, m.title),
            m.summary ? el("div", null, m.summary) : null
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
    const filterButtons = document.querySelectorAll(".filter-btn");
    filterButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        currentFilter = btn.dataset.filter || "unread";
        filterButtons.forEach((b) =>
          b.setAttribute("aria-pressed", b === btn ? "true" : "false")
        );
        renderAll();
      });
    });

    const markAllBtn = document.getElementById("mark-all-read");
    if (markAllBtn) {
      markAllBtn.addEventListener("click", () => {
        if (!report) return;
        const ids = [
          ...(report.openQuestions || []).map((q) => q.id),
          ...(report.highlights || []).map((h) => h.id),
        ];
        const unread = ids.filter((id) => !isRead(id));
        if (!unread.length) return;
        if (!window.confirm(`未確認の ${unread.length} 件をすべて確認済みにしますか？`)) return;
        for (const id of unread) setRead(id, true);
        saveReadMap();
        renderAll();
      });
    }

    const resetBtn = document.getElementById("reset-read");
    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        if (!Object.keys(readMap).length) return;
        if (!window.confirm("確認済みのチェックをすべて外しますか？")) return;
        readMap = {};
        saveReadMap();
        renderAll();
      });
    }

    const undoBtn = document.getElementById("undo-btn");
    if (undoBtn) {
      undoBtn.addEventListener("click", () => {
        if (!lastAction) return;
        setRead(lastAction.id, lastAction.prevChecked);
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
