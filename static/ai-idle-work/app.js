(function () {
  "use strict";

  const STORAGE_KEY = "gyousei-lab:aiIdleWorkRead:v1";
  let report = null;
  let readMap = {};
  let currentFilter = "all";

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
    const el = document.getElementById("storage-warn");
    if (el) el.hidden = false;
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

  function formatStamp(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    const parts = new Intl.DateTimeFormat("ja-JP", {
      timeZone: "Asia/Tokyo",
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(d);
    const get = (type) => (parts.find((p) => p.type === type) || {}).value || "";
    return `${get("month")}/${get("day")} ${get("hour")}:${get("minute")}`;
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

  function makeCheckButton(id, unreadLabel, readLabel) {
    const checked = isRead(id);
    const stamp = checked ? formatStamp(readMap[id]) : "";
    const btn = el(
      "button",
      {
        type: "button",
        className: "check-btn",
        "aria-pressed": checked ? "true" : "false",
        "data-read-id": id,
        onClick: () => {
          setRead(id, !isRead(id));
          saveReadMap();
          renderAll();
        },
      },
      el("span", { className: "box", "aria-hidden": "true" }, checked ? "✓" : ""),
      el("span", null, checked ? readLabel : unreadLabel),
      stamp ? el("span", { className: "read-at" }, `(${stamp})`) : null
    );
    return btn;
  }

  function makeLinkRow(links) {
    if (!links || !links.length) return null;
    return el(
      "div",
      { className: "link-row" },
      ...links.map((lk) =>
        el("a", { className: "link-chip", href: lk.href }, `${lk.label} を開く →`)
      )
    );
  }

  function makeProposalBox(proposalFile) {
    const p = report && report.proposals ? report.proposals[proposalFile] : null;
    if (!p) return null;
    const bodyChildren = [];
    if (p.summary) {
      bodyChildren.push(el("p", { className: "proposal-summary" }, p.summary));
    }
    for (const opt of p.options || []) {
      bodyChildren.push(
        el(
          "div",
          { className: "proposal-opt" },
          el("h4", null, opt.heading),
          opt.bullets && opt.bullets.length
            ? el("ul", null, ...opt.bullets.map((b) => el("li", null, b)))
            : null
        )
      );
    }
    bodyChildren.push(
      el("p", { className: "session-sub", style: "margin-top:8px" }, `全文ファイル：${p.sourcePath}`)
    );
    return el(
      "details",
      { className: "proposal-box" },
      el("summary", null, `提案書の中身を開く：${p.title}`),
      ...bodyChildren
    );
  }

  function matchesFilter(id) {
    if (currentFilter === "unread") return !isRead(id);
    if (currentFilter === "read") return isRead(id);
    return true;
  }

  function renderStats() {
    const questions = report.questions || [];
    const allChanges = (report.sessions || []).flatMap((s) => s.changes || []);
    const unreadQ = questions.filter((q) => !isRead(q.id)).length;
    const unreadC = allChanges.filter((c) => !isRead(c.id)).length;

    setText("hero-updated", report.latestDate ? `最終記録 ${report.latestDate}` : "記録なし");
    setText("stat-questions", `未確認 ${unreadQ} / ${questions.length}件`);
    setText("stat-changes", `未読 ${unreadC} / ${allChanges.length}件`);
    const activeList = (report.summary && report.summary.activeTasks) || [];
    setText("stat-active", activeList.length ? activeList.join("／") : "なし");
    setText("stat-sessions", `${(report.sessions || []).length}回`);

    const qPill = document.getElementById("questions-pill");
    if (qPill) {
      qPill.textContent = unreadQ === 0 ? `すべて確認済み（${questions.length}件）` : `未確認 ${unreadQ}件`;
      qPill.className = "count-pill" + (unreadQ === 0 ? " all-done" : "");
    }
    const cPill = document.getElementById("changes-pill");
    if (cPill) {
      cPill.textContent = unreadC === 0 ? `すべて既読（${allChanges.length}件）` : `未読 ${unreadC}件`;
      cPill.className = "count-pill" + (unreadC === 0 ? " all-done" : "");
    }
  }

  function renderQuestions() {
    const container = document.getElementById("questions-list");
    const questions = (report.questions || []).filter((q) => matchesFilter(q.id));
    if (!questions.length) {
      const msg =
        currentFilter === "unread"
          ? "未確認の質問はありません。"
          : currentFilter === "read"
            ? "確認済みの質問はまだありません。"
            : "いま判断待ちの質問はありません。";
      container.replaceChildren(el("div", { className: "empty-msg" }, msg));
      return;
    }

    const nodes = questions.map((q) => {
      const read = isRead(q.id);
      const meta = el(
        "div",
        { className: "item-meta" },
        el("span", { className: "tag actor" }, `${q.sessionDate}・${q.sessionActor}`),
        ...(q.taskTags || []).map((t) => el("span", { className: "tag" }, t))
      );
      const head = el(
        "div",
        { className: "item-top" },
        el("div", { className: "item-head-main" }, meta, el("h3", { className: "item-title" }, q.title)),
        makeCheckButton(q.id, "確認した", "確認済み")
      );
      const children = [head];
      if (q.body && q.body !== q.title) {
        children.push(el("p", { className: "item-body" }, q.body));
      }
      const links = makeLinkRow(q.links);
      if (links) children.push(links);
      for (const pf of q.proposals || []) {
        const box = makeProposalBox(pf);
        if (box) children.push(box);
      }
      return el("article", { className: "item-card question-card" + (read ? " is-read" : "") }, ...children);
    });
    container.replaceChildren(...nodes);
  }

  function renderSessions() {
    const container = document.getElementById("sessions-list");
    const renderedSessions = [];

    for (const session of report.sessions || []) {
      const allItems = session.changes || [];
      const visibleItems = allItems.filter((c) => matchesFilter(c.id));
      if (!visibleItems.length) continue;

      const allReadInSession = allItems.length > 0 && allItems.every((c) => isRead(c.id));
      const unreadInSession = allItems.filter((c) => !isRead(c.id)).length;

      const batchBtn = el(
        "button",
        {
          type: "button",
          className: "check-btn",
          "aria-pressed": allReadInSession ? "true" : "false",
          onClick: () => {
            const target = !allReadInSession;
            for (const c of allItems) {
              setRead(c.id, target);
            }
            saveReadMap();
            renderAll();
          },
        },
        el("span", { className: "box", "aria-hidden": "true" }, allReadInSession ? "✓" : ""),
        el("span", null, allReadInSession ? "この回は既読" : `この回をまとめて読んだ（残り${unreadInSession}）`)
      );

      const head = el(
        "div",
        { className: "session-head" },
        el(
          "div",
          null,
          el(
            "div",
            { className: "item-meta" },
            el("span", { className: "tag actor" }, `${session.date}・${session.actor}`),
            el("span", { className: "session-sub" }, `変更 ${allItems.length}件`)
          ),
          el("h3", null, session.title || "自律作業")
        ),
        batchBtn
      );

      const cards = visibleItems.map((c) => {
        const read = isRead(c.id);
        const meta = el(
          "div",
          { className: "item-meta" },
          ...(c.taskTags || []).map((t) => el("span", { className: "tag" }, t)),
          ...(c.commits || []).map((h) => el("span", { className: "tag commit" }, h))
        );
        const top = el(
          "div",
          { className: "item-top" },
          el("div", { className: "item-head-main" }, (c.taskTags.length || c.commits.length) ? meta : null, el("h4", { className: "item-title" }, c.title)),
          makeCheckButton(c.id, "読んだ", "既読")
        );
        const bodyNodes = [top];
        if (c.body && c.body !== c.title) {
          bodyNodes.push(el("p", { className: "item-body" }, c.body));
        }
        const links = makeLinkRow(c.links);
        if (links) bodyNodes.push(links);
        for (const pf of c.proposals || []) {
          const box = makeProposalBox(pf);
          if (box) bodyNodes.push(box);
        }
        return el("article", { className: "item-card change-card" + (read ? " is-read" : "") }, ...bodyNodes);
      });

      const blockChildren = [head, el("div", { className: "card-list" }, ...cards)];

      // 検証・気づき・引き継ぎは折りたたみで収納
      const hasDetails =
        (session.verified && session.verified.length) ||
        (session.notFound && session.notFound.length) ||
        (session.notes && session.notes.length) ||
        session.nextFrom;
      if (hasDetails) {
        const detailNodes = [el("summary", null, "確かめたこと・気づき・次の回への引き継ぎを見る")];
        if (session.verified && session.verified.length) {
          detailNodes.push(
            el("h4", null, "確かめたこと"),
            el("ul", null, ...session.verified.map((v) => el("li", null, v)))
          );
        }
        if (session.notFound && session.notFound.length) {
          detailNodes.push(
            el("h4", null, "異常が見つからなかった範囲"),
            el("ul", null, ...session.notFound.map((v) => el("li", null, v)))
          );
        }
        if (session.notes && session.notes.length) {
          detailNodes.push(
            el("h4", null, "気づいたこと（直していない）"),
            el("ul", null, ...session.notes.map((v) => el("li", null, v)))
          );
        }
        if (session.nextFrom) {
          detailNodes.push(el("h4", null, "次の回はここから"), el("p", null, session.nextFrom));
        }
        blockChildren.push(el("details", { className: "session-details" }, ...detailNodes));
      }

      renderedSessions.push(el("section", { className: "session-block" }, ...blockChildren));
    }

    if (!renderedSessions.length) {
      const msg =
        currentFilter === "unread"
          ? "未読の変更点はありません。すべて読み終わっています。"
          : currentFilter === "read"
            ? "既読にした変更点はまだありません。"
            : "変更の記録がありません。";
      container.replaceChildren(el("div", { className: "empty-msg" }, msg));
      return;
    }
    container.replaceChildren(...renderedSessions);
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

  function renderTasks() {
    const body = document.getElementById("tasks-body");
    const rows = (report.tasks || []).map((t) =>
      el(
        "tr",
        null,
        el("td", { className: "code" }, t.code),
        el("td", null, el("span", { className: statusClass(t.status) }, t.status)),
        el("td", null, t.name),
        el("td", { className: "session-sub" }, (t.badges || []).join(" ／ ") || "—")
      )
    );
    body.replaceChildren(...rows);
  }

  function renderAll() {
    if (!report) return;
    renderStats();
    renderQuestions();
    renderSessions();
    renderTasks();
  }

  function setText(id, text) {
    const node = document.getElementById(id);
    if (node) node.textContent = text;
  }

  function bindToolbar() {
    const filterButtons = document.querySelectorAll(".filter-btn");
    filterButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        currentFilter = btn.dataset.filter || "all";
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
          ...(report.questions || []).map((q) => q.id),
          ...(report.sessions || []).flatMap((s) => (s.changes || []).map((c) => c.id)),
        ];
        const unread = ids.filter((id) => !isRead(id));
        if (!unread.length) return;
        if (!window.confirm(`未読の ${unread.length} 件をすべて既読にしますか？`)) return;
        for (const id of unread) setRead(id, true);
        saveReadMap();
        renderAll();
      });
    }

    const resetBtn = document.getElementById("reset-read");
    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        if (!Object.keys(readMap).length) return;
        if (!window.confirm("「読んだ」「確認した」のチェックをすべて外しますか？")) return;
        readMap = {};
        saveReadMap();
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
        errBox.textContent = "自律作業のまとめデータ（report.json）を読み込めませんでした。";
      }
      console.warn(error);
    }
  }
}());
