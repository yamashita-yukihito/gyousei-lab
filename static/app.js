(function () {
  "use strict";

  const APP_VERSION = "20261225-15";
  const API = "api";
  const PAGE_SIZE = 250;
  const MASTERY_SCORE = 3;
  const RAPID_TARGET_SECONDS = 10;
  const SESSION_KEY = "gyousei_production_session_v1";
  const PENDING_ATTEMPTS_KEY = "gyousei_production_pending_attempts_v1";
  const CARD_PENDING_PREFIX = "gyousei_production_card_pending_v1:";
  const CARD_FAILED_PREFIX = "gyousei_production_card_failed_v1:";
  const PENDING_FAILED_PREFIX = "gyousei_production_pending_failed_v1:";

  const state = {
    // 「今日の学習」（py-fsrs）。期日はサーバー側で毎回導出するので端末には持たない。
    todayQueue: [],
    todayQueueCounts: null,
    todayQueueNextDueAt: null,
    todayQueueError: null,
    todayQueueLoading: false,
    // 「今日の学習」の取得の通し番号。いちばん新しい応答だけを採るために使う。
    todayQueueToken: 0,
    // 「答えを見る」で開いた回。回答として記録しない。
    studyRevealedOnly: false,
    // 直前の回答が正解だったか。誤答のときは4評価を出さない（自動でAgain）。
    studyLastCorrect: null,
    // 「今日の学習」の各カードが new（はじめて）か review（復習）か。サーバーの items から作る。
    todayQueueStates: null,
    // 出題中のカードが「はじめて」か「復習」か。出題した時点で決める。
    studyCurrentKind: null,
    // 「指定したカード」ビュー。通し演習の結果などからURLで渡されたカードIDの並び。
    pickedCardIds: [],
    pickedLabel: "",
    overview: {},
    dataInventory: {},
    questions: [],
    officialChecks: [],
    studyDeckDefinitions: [],
    activeStudyDeck: null,
    studyDecks: [],
    subjects: [],
    cards: [],
    relatedEvidence: [],
    claudeReviews: [],
    claudeRuns: [],
    similarityPairs: [],
    decisions: new Map(),
    progress: emptyProgress(),
    questionById: new Map(),
    checkById: new Map(),
    evidenceById: new Map(),
    studyById: new Map(),
    studySearchIndex: new Map(),
    studyTimerId: null,
    rapidQueue: [],
    rapidLog: [],
    studyFiltered: [],
    studyCurrent: null,
    studyIndex: 0,
    studyAnswered: false,
    studyShownAt: null,
    studyStartedAt: null,
    cardServerProgress: {},
    cardProgress: {},
    cardPendingAttempts: [],
    studyLastAttemptId: null,
    cardStorageMode: "loading",
    cardSaveChain: Promise.resolve(),
    cardApiAvailable: false,
    weaknessAnalysis: { available: false, summary: {}, targets: [] },
    weaknessTargets: new Map(),
    quizPool: [],
    quizIndex: 0,
    quizAnswered: false,
    pickedQuestionIds: [],
    writtenAllItems: [],
    writtenItems: [],
    writtenIndex: 0,
    writtenDrafts: new Map(),
    cardIndex: 0,
    claudeFiltered: [],
    claudeIndex: 0,
    similarityQueue: [],
    similarityIndex: 0,
    sessionId: loadSessionId(),
    pendingAttempts: loadPendingAttempts(),
    shownAtByQuestion: new Map(),
    startedAtByQuestion: new Map(),
    saving: false,
    loadedTabs: new Set(["study", "cards", "diagrams", "about"]),
    tabLoadPromises: new Map(),
    similarityLoaded: false,
    editorCardId: null,
    editorOriginal: null,
    editorFigureChoices: [],
    importTargetId: null,
    importCardId: null,
    importEditable: null,
    studyLastSelected: null
  };

  const $ = (id) => document.getElementById(id);

  document.addEventListener("DOMContentLoaded", init);

  async function init() {
    bindTabs();
    bindCardTools();
    bindCardIdCopy();
    bindStudyEvents();
    bindQuizEvents();
    bindWrittenEvents();
    bindCardEvents();
    bindClaudeEvents();
    bindSimilarityEvents();
    window.addEventListener("online", () => {
      syncPendingAttempts();
      scheduleCardPendingSync();
    });
    loadMinpoDrillIndex();
    loadCardPriorityIndex();
    loadCardHintIndex();

    try {
      let studyReady = false;
      const cardRequest = fetchAllCardPages()
        .then((payload) => ({ payload, error: null }))
        .catch((error) => ({ payload: {}, error }));
      const weaknessRequest = fetchJson(API + "/learning-analysis")
        .then((payload) => ({ payload, error: null }))
        .catch((error) => ({ payload: { available: false }, error }));
      const [overview, cardResult, weaknessResult] = await Promise.all([
        fetchJson(API + "/overview"),
        cardRequest,
        weaknessRequest
      ]);

      ingestInitialData(overview, cardResult.payload, weaknessResult.payload);
      if (weaknessResult.error) {
        console.warn("弱点分析だけ読み込めませんでした", weaknessResult.error);
      }
      await syncPendingAttempts();
      renderSummary();
      try {
        await setupStudy(cardResult.error);
        studyReady = true;
      } catch (cardSetupError) {
        $("study-loading").hidden = true;
        $("study-error").hidden = false;
        $("study-card").hidden = true;
        $("study-storage-status").textContent = "学習カードAPIを利用できません";
        $("study-storage-status").className = "study-storage error";
        console.warn("学習カード画面だけ初期化できませんでした", cardSetupError);
      }
      try { setupCards(); } catch (cardListError) { console.warn("解説カード一覧だけ初期化できませんでした", cardListError); }
      renderAbout();
      $("global-loading").hidden = true;
      const requestedTab = location.hash.slice(1);
      // cardIdの指定はタブ指定より優先し、必ず○×学習の対象カードを開く。
      const openedRequestedCard = studyReady && openRequestedStudyCard(location.search)
        || studyReady && openRequestedPickedCards(location.search)
        || openRequestedPickedQuestions(location.search);
      if (
        !openedRequestedCard
        && requestedTab
        && requestedTab !== "study"
        && document.querySelector('[data-tab="' + CSS.escape(requestedTab) + '"]')
      ) {
        activateTab(requestedTab);
      }
    } catch (error) {
      $("global-loading").hidden = true;
      $("global-error").hidden = false;
      $("global-error").textContent = "本番データを読み込めませんでした。少し待って再読み込みしてください。";
      console.error(error);
    }
  }

  function ingestInitialData(overview, cardPayload, weaknessPayload) {
    state.overview = overview || {};
    state.dataInventory = state.overview.dataInventory || {};
    state.cards = pickArray(cardPayload, ["explanationCards", "cards", "items"]);
    state.studyDeckDefinitions = pickArray(cardPayload, ["studyDecks", "decks"]);
    state.subjects = pickArray(cardPayload, ["subjects", "subjectCatalog"]);
    state.activeStudyDeck = cardPayload.studyDeck || state.studyDeckDefinitions.find((deck) => deck.isDefault || deck.default) || state.studyDeckDefinitions[0] || null;
    state.studyDecks = state.cards.slice();
    state.relatedEvidence = pickArray(cardPayload, ["relatedQuestionEvidence", "evidence"]);
    state.progress = normalizeProgress(
      overview.progress || overview.answerProgress || overview.statistics || overview
    );
    state.evidenceById = new Map(state.relatedEvidence.map((item) => [item.choiceId, item]));
    state.studyById = new Map(state.studyDecks.map((item) => [studyCardId(item), item]));
    ingestWeaknessAnalysis(weaknessPayload);
  }

  function mergeQuestionPayloads(payloads) {
    const questionsById = new Map(state.questions.map((question) => [question.id, question]));
    const checksById = new Map(
      state.officialChecks.map((check) => [check.id || check.questionId, check])
    );
    payloads.forEach((payload) => {
      pickArray(payload, ["questions", "items"]).forEach((question) => {
        questionsById.set(question.id, question);
        (question.officialAnswerChecks || []).forEach((check) => {
          checksById.set(check.id || check.questionId, check);
        });
      });
      pickArray(payload, ["officialAnswerChecks", "answerChecks", "checks"]).forEach((check) => {
        checksById.set(check.id || check.questionId, check);
      });
    });
    state.questions = Array.from(questionsById.values());
    state.officialChecks = Array.from(checksById.values());
    state.questionById = questionsById;
    state.checkById = new Map(
      state.officialChecks.map((check) => [check.questionId, check])
    );
  }

  function pickArray(payload, keys) {
    if (Array.isArray(payload)) return payload;
    for (const key of keys) {
      if (payload && Array.isArray(payload[key])) return payload[key];
    }
    return [];
  }

  async function fetchJson(url, options) {
    const response = await fetch(url, Object.assign({ cache: "no-store" }, options || {}));
    let payload = null;
    try { payload = await response.json(); } catch (_) { /* handled below */ }
    if (!response.ok) {
      const error = new Error((payload && payload.error) || ("HTTP " + response.status));
      error.status = response.status;
      error.payload = payload;
      throw error;
    }
    return payload || {};
  }

  function pagedUrl(path, offset) {
    const separator = path.includes("?") ? "&" : "?";
    return path + separator + "limit=" + PAGE_SIZE + "&offset=" + offset;
  }

  async function fetchAllItems(path, keys) {
    const items = [];
    const payloads = [];
    let firstPayload = null;
    let offset = 0;
    let revision = null;
    while (true) {
      const payload = await fetchJson(pagedUrl(path, offset));
      payloads.push(payload);
      if (!firstPayload) firstPayload = payload;
      const pageRevision = payload.bundle && payload.bundle.revision;
      if (revision && pageRevision && revision !== pageRevision) {
        throw new Error("読込中に教材が更新されました。もう一度開いてください。");
      }
      revision = revision || pageRevision || null;
      const pageItems = pickArray(payload, keys);
      items.push(...pageItems);
      const page = payload.page || {};
      if (!page.hasMore) break;
      if (!pageItems.length) throw new Error("ページングされたデータを最後まで取得できません");
      offset += pageItems.length;
    }
    return { payload: firstPayload || {}, payloads, items };
  }

  async function fetchAllCardPages() {
    const result = await fetchAllItems(API + "/cards", ["explanationCards", "cards", "items"]);
    const cards = result.items;
    const evidenceById = new Map();
    result.payloads.forEach((payload) => {
      pickArray(payload, ["relatedQuestionEvidence", "evidence"]).forEach((item) => {
        evidenceById.set(item.choiceId, item);
      });
    });
    return Object.assign({}, result.payload, {
      explanationCards: cards,
      relatedQuestionEvidence: Array.from(evidenceById.values())
    });
  }

  function bindTabs() {
    document.querySelectorAll("[data-tab]").forEach((button) => {
      button.addEventListener("click", () => activateTab(button.dataset.tab));
    });
    bindTabMenus();
  }

  // 上部の ▼（<details class="tab-menu">）。2026-12-17 入口の整理（B1）で足した。
  // 1つ開いたらほかは閉じ、中の項目を押したとき・外側を押したとき・Escで閉じる。
  function bindTabMenus() {
    const menus = Array.from(document.querySelectorAll(".app-tabs .tab-menu"));
    if (!menus.length) return;
    const closeAll = (except) => menus.forEach((menu) => { if (menu !== except) menu.open = false; });
    menus.forEach((menu) => {
      menu.addEventListener("toggle", () => { if (menu.open) closeAll(menu); });
      menu.querySelectorAll(".tab-menu-list .tab-button").forEach((item) => {
        item.addEventListener("click", () => { menu.open = false; });
      });
    });
    document.addEventListener("click", (event) => {
      if (!event.target.closest(".app-tabs .tab-menu")) closeAll(null);
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closeAll(null);
    });
  }

  function activateTab(name) {
    document.querySelectorAll("[data-tab]").forEach((button) => {
      const active = button.dataset.tab === name;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    document.querySelectorAll("[data-panel]").forEach((panel) => {
      panel.hidden = panel.dataset.panel !== name;
    });
    history.replaceState(null, "", "#" + name);
    ensureTabLoaded(name).catch((error) => {
      showLazyStatus(name, "error", "この画面のデータを読み込めませんでした。再読み込みしてください。");
      console.error(error);
    });
    window.scrollTo({ top: document.querySelector(".app-tabs").offsetTop - 4, behavior: motionBehavior() });
  }

  function ensureTabLoaded(name) {
    if (state.loadedTabs.has(name)) return Promise.resolve();
    if (state.tabLoadPromises.has(name)) return state.tabLoadPromises.get(name);
    const loader = {
      quiz: loadQuizTab,
      written: loadWrittenTab,
      claude: loadClaudeTab,
      similarity: loadSimilarityTab
    }[name];
    if (!loader) return Promise.resolve();
    showLazyStatus(name, "loading", "この画面のデータを読み込んでいます…");
    const promise = loader()
      .then(() => {
        state.loadedTabs.add(name);
        showLazyStatus(name, "ready", "");
      })
      .finally(() => state.tabLoadPromises.delete(name));
    state.tabLoadPromises.set(name, promise);
    return promise;
  }

  function showLazyStatus(name, status, message) {
    const node = $(name + "-loading");
    if (!node) return;
    node.hidden = status === "ready";
    node.className = "message-card" + (status === "error" ? " error" : "");
    node.textContent = message;
  }

  async function loadQuizTab() {
    const [regular, multipleBlank] = await Promise.all([
      fetchAllItems(API + "/questions?format=regular", ["questions", "items"]),
      fetchAllItems(API + "/questions?format=multiple_blank", ["questions", "items"])
    ]);
    mergeQuestionPayloads([regular.payload, multipleBlank.payload, {
      items: [...regular.items, ...multipleBlank.items]
    }]);
    setupQuiz();
  }

  async function loadWrittenTab() {
    const written = await fetchAllItems(
      API + "/questions?format=written",
      ["questions", "items"]
    );
    mergeQuestionPayloads([written.payload, { items: written.items }]);
    setupWritten();
  }

  async function loadClaudeTab() {
    const result = await fetchAllItems(
      API + "/claude-reviews",
      ["claudeReviews", "reviews", "items"]
    );
    state.claudeReviews = result.items;
    state.claudeRuns = pickArray(result.payload, ["claudeRuns", "runs"]);
    const questionIds = uniqueSorted(
      state.claudeReviews
        .map((review) => /^(.*):choice:[^:]+$/.exec(review.candidateId || ""))
        .filter(Boolean)
        .map((match) => match[1])
    );
    const contextPayloads = await Promise.all(
      questionIds.map((questionId) =>
        fetchJson(API + "/questions?questionId=" + encodeURIComponent(questionId) + "&limit=1")
          .catch(() => ({}))
      )
    );
    mergeQuestionPayloads(contextPayloads);
    setupClaude();
  }

  async function loadSimilarityTab() {
    const result = await fetchAllItems(
      API + "/similarities",
      ["similarityPairs", "pairs", "items"]
    );
    state.similarityPairs = result.items;
    const latest = result.payload.latestDecisions || result.payload.decisions || result.payload.latest || {};
    state.decisions = normalizeDecisionMap(latest);
    state.similarityPairs.forEach((pair) => {
      if (pair.latestDecision && pair.decisionState !== "stale") {
        state.decisions.set(pair.id, normalizeDecision(pair.latestDecision));
      }
    });
    state.similarityLoaded = true;
    setupSimilarity();
  }

  function renderSummary() {
    const catalog = state.overview.catalog || {};
    const summary = state.overview.summary || {};
    const formatCounts = summary.questionFormatCounts || {};
    const questionCount = safeCount(catalog.questions);
    const writtenCount = safeCount(formatCounts.written);
    const reviewCount = safeCount(catalog.claudeReviews);
    const similarityCount = safeCount(catalog.similarityPairs);
    $("summary-questions").textContent = questionCount + "問";
    $("summary-subjects").textContent = state.subjects.map((subject) => subject.label).join("・") || "科目情報なし";
    $("summary-written").textContent = writtenCount + "問";
    $("summary-claude").textContent = reviewCount + "肢";
    $("summary-claude-note").textContent = "AI一次確認 / 655肢中";
    $("summary-similarity").textContent = similarityCount + "組";
    const coverage = state.dataInventory && state.dataInventory.coverage;
    $("source-data-status").textContent = state.dataInventory.available && coverage
      ? "全分野20年分 " + countLabel(coverage.storedQuestionUnits) + "問を保存・構造化済み"
      : "全分野の保存件数を確認できません";
    const cardCount = state.studyDecks.length;
    $("study-tab-count").textContent = cardCount ? cardCount + "問" : "利用不可";
    $("editorial-tab-count").textContent = cardCount ? cardCount + "論点" : "利用不可";
    $("study-card-status").textContent = cardCount
      ? "A・B二案・C・解説・常識力まで編集済みの学習カードは現在" + cardCount + "論点です。"
      : "学習カードAPIは現在利用できません。";
    $("editorial-card-count").textContent = cardCount ? "現在" + cardCount + "論点あります。" : "現在利用できません。";
    $("pipeline-card-count").textContent = cardCount ? "現在" + cardCount + "論点" : "現在利用不可";
    if ($("production-status")) {
      $("production-status").textContent = "本番掲載は現在" + questionCount + "問です。";
    }
    if ($("quiz-tab-count")) {
      $("quiz-tab-count").textContent =
        safeCount(formatCounts.regular) + safeCount(formatCounts.multiple_blank) + "問";
    }
    if ($("written-tab-count")) $("written-tab-count").textContent = writtenCount + "問";
    if ($("claude-tab-count")) $("claude-tab-count").textContent = reviewCount + "件";
    if ($("similarity-tab-count")) $("similarity-tab-count").textContent = similarityCount + "組";
    updateSimilaritySummary();
  }

  // ---- Frequent-topic OX study cards -----------------------------------

  function ingestWeaknessAnalysis(payload) {
    const analysis = payload && typeof payload === "object" ? payload : {};
    const targets = Array.isArray(analysis.targets)
      ? analysis.targets.filter((target) =>
        target && typeof target.cardId === "string" &&
        ["weak", "watch"].includes(target.status)
      )
      : [];
    state.weaknessAnalysis = {
      available: analysis.available === true,
      analysis: analysis.analysis || {},
      freshness: analysis.freshness || {},
      summary: analysis.summary || {},
      targets
    };
    state.weaknessTargets = new Map(targets.map((target) => [target.cardId, target]));
  }

  async function loadWeaknessAnalysis() {
    try {
      ingestWeaknessAnalysis(await fetchJson(API + "/learning-analysis"));
      renderStudyViewSummary();
      if (state.cardApiAvailable) {
        renderStudyScopeSummary();
        if (state.studyCurrent) renderStudyBadges(state.studyCurrent);
      }
      return true;
    } catch (error) {
      console.warn("弱点分析を更新できませんでした", error);
      return false;
    }
  }

  // 絞り込みを変えたあとの共通の後始末。「今日の学習」のときはキューを組み直す。
  // **プログラムから value を代入した場合も必ずここへ通す。** 代入では change が
  // 発火しないので、通さないと前の条件で組んだキューがそのまま残る。
  function reloadStudyAfterFilterChange() {
    if ($("study-scope").value === "today") {
      loadTodayQueue();
      return;
    }
    refreshStudyPool();
  }

  function bindStudyEvents() {
    $("study-subject").addEventListener("change", () => {
      refreshStudyTopicOptions();
      renderStudySubjectPoints();
      refreshStudyPool();
    });
    $("study-topic").addEventListener("change", refreshStudyPool);
    // 検索は打つたびに絞り込みが変わる。「今日の学習」のときは、
    // 打ち終わるのを待たずにキューも組み直さないと、前の語で作った並びと交差してしまう。
    const onSearchChanged = () => {
      if ($("study-scope").value === "today") {
        scheduleTodayQueueReload();
        return;
      }
      refreshStudyPool();
    };
    $("study-search").addEventListener("input", onSearchChanged);
    $("study-search").addEventListener("search", onSearchChanged);
    $("study-clear-search").addEventListener("click", () => {
      $("study-search").value = "";
      // 値をプログラムから変えても input / search は発火しない。
      // 同じ処理へ通さないと、検索語付きで組んだキューがそのまま残る。
      onSearchChanged();
      $("study-search").focus();
    });
    $("study-view").addEventListener("change", () => {
      updateStudyViewControls();
      if (!isPickedStudyView() && $("study-scope").value === "today") {
        loadTodayQueue();
        return;
      }
      refreshStudyPool();
    });
    ["study-subject", "study-topic"].forEach((id) => {
      $(id).addEventListener("change", () => {
        if ($("study-scope").value === "today") loadTodayQueue();
      });
    });
    $("study-reveal").addEventListener("click", revealStudyCard);
    // 回答せずに次へ進む。「答えを見る」を押さなくても飛ばせるようにする（2026-10-30に利用者が依頼）。
    $("study-skip").addEventListener("click", () => {
      if (isRapidStudyView() || state.studyAnswered) return;
      stopStudyTimer();
      showNextStudyCard();
    });
    $("study-show-answer").checked = studyShowAnswerEnabled();
    $("study-show-answer").addEventListener("change", () => {
      try { localStorage.setItem(STUDY_SHOW_ANSWER_KEY, $("study-show-answer").checked ? "on" : "off"); } catch (_) {}
      renderStudyHints(state.studyCurrent);
      renderStudyAnswerPreview();
    });
    // ブラウザが再読み込みでselectの値を復元しても、黙って絞り続けないよう必ず戻す。
    $("study-easy").value = "off";
    $("study-easy").addEventListener("change", () => {
      syncStudyEasyControls();
      refreshStudyPool();
    });
    $("study-clear-easy").addEventListener("click", () => {
      $("study-easy").value = "off";
      syncStudyEasyControls();
      refreshStudyPool();
    });
    // 「最近解いたカード」も再読み込みで必ず「使わない」へ戻す（黙って絞り続けない）。時間だけは端末に覚える。
    $("study-recent").value = "off";
    $("study-recent-hours").value = String(storedStudyRecentHours());
    $("study-recent").addEventListener("change", onStudyRecentChanged);
    $("study-recent-hours").addEventListener("input", () => {
      const hours = studyRecentHours();
      if (hours === null) return;
      try { localStorage.setItem(STUDY_RECENT_HOURS_KEY, String(hours)); } catch (_) {}
      syncStudyRecentControls();
      if (studyRecentOn()) refreshStudyPool();
    });
    $("study-clear-recent").addEventListener("click", () => {
      $("study-recent").value = "off";
      onStudyRecentChanged();
    });
    $("study-kind").addEventListener("change", () => {
      try { localStorage.setItem(STUDY_KIND_KEY, $("study-kind").value); } catch (_) {}
      if ($("study-scope").value === "today") {
        loadTodayQueue();
        return;
      }
      refreshStudyPool();
    });
    $("study-frequency-level").addEventListener("change", () => {
      try { localStorage.setItem(STUDY_FREQ_KEY, $("study-frequency-level").value); } catch (_) {}
      // 「今日の学習」も同じ母集団から組み直す。組み直さないと、範囲外のカードで
      // その日の枠を使ったキューがそのまま残る。
      reloadStudyAfterFilterChange();
    });
    $("study-scope").addEventListener("change", () => {
      $("study-pace-row").hidden = $("study-scope").value !== "today";
      if ($("study-scope").value === "today") {
        loadTodayQueue();
        return;
      }
      refreshStudyPool();
    });
    try {
      const storedKind = localStorage.getItem(STUDY_KIND_KEY);
      if (storedKind) $("study-kind").value = storedKind;
    } catch (_) {}
    try {
      const storedFreq = localStorage.getItem(STUDY_FREQ_KEY);
      // 覚えの無い値が入っていたら「すべて」のまま。黙って絞らない。
      if (storedFreq && (storedFreq === "all" || FREQUENCY_RANK.includes(storedFreq))) {
        $("study-frequency-level").value = storedFreq;
      }
    } catch (_) {}
    $("study-pace").value = todayPace();
    $("study-pace").addEventListener("change", () => {
      try { localStorage.setItem(TODAY_PACE_KEY, $("study-pace").value); } catch (_) {}
      loadTodayQueue();
    });
    $("study-certain-button").addEventListener("click", () => {
      const item = state.studyCurrent;
      if (!item) return;
      const certain = isStudyCertain(item);
      sendCardMark({
        action: certain ? "uncertain" : "certain",
        cardId: studyCardId(item),
        statusNode: $("study-certain-status"),
        message: certain ? "「絶対覚えた」を解除しました。" : "「絶対覚えた」に入れました。おまかせ・苦手では出なくなります（「全問題を出す」には出ます）。"
      });
    });
    $("study-reset-button").addEventListener("click", () => {
      const item = state.studyCurrent;
      if (!item) return;
      sendCardMark({
        action: "reset",
        cardId: studyCardId(item),
        statusNode: $("study-certain-status"),
        message: "この問題の習得判定をリセットしました。過去の回答はそのまま残っています。"
      });
    });
    $("study-reset-all").addEventListener("click", () => {
      if (!window.confirm("習得済みの判定をすべてリセットします。過去の回答・卒業した事実・「絶対覚えた」は消えません。よろしいですか？")) return;
      sendCardMark({
        action: "reset",
        scope: "deck",
        statusNode: $("study-graduated-status"),
        refreshPool: true,
        message: "習得済みをすべてリセットしました。「絶対覚えた」はそのまま残っています。"
      });
    });
    $("study-confidence-buttons").addEventListener("click", (event) => {
      const button = event.target.closest("[data-study-confidence]");
      if (!button) return;
      chooseStudyRating(button.dataset.studyConfidence);
    });
    // キーボードの 1〜4。反復を速く進めるため。
    document.addEventListener("keydown", (event) => {
      if (!isStudyPanelActive() || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      const rating = { "1": "again", "2": "hard", "3": "good", "4": "easy" }[event.key];
      if (!rating) return;
      event.preventDefault();
      chooseStudyRating(rating);
    });
    $("study-graduated-list").addEventListener("click", (event) => {
      const button = event.target.closest("[data-graduated-action]");
      if (!button) return;
      const action = button.dataset.graduatedAction;
      sendCardMark({
        action: action === "release" ? "uncertain" : "reset",
        cardId: button.dataset.cardId,
        statusNode: $("study-graduated-status"),
        refreshPool: true,
        message: action === "release"
          ? "「絶対覚えた」を解除しました。出題に戻ります。"
          : "習得判定をリセットしました。出題に戻ります。"
      });
    });
    $("study-order").addEventListener("change", () => { state.studyIndex = 0; });
    $("study-next").addEventListener("click", showNextStudyCard);
    $("study-show-all").addEventListener("click", () => {
      $("study-view").value = "standard";
      $("study-scope").value = "all";
      updateStudyViewControls();
      refreshStudyPool();
    });
    $("study-show-all-topics").addEventListener("click", () => {
      $("study-subject").value = "all";
      refreshStudyTopicOptions();
      $("study-topic").value = "all";
      // 「今日の学習」のときは科目を戻しただけでキューが古いままになる。
      reloadStudyAfterFilterChange();
    });
    $("study-clear-frequency").addEventListener("click", () => {
      $("study-frequency-level").value = "all";
      try { localStorage.setItem(STUDY_FREQ_KEY, "all"); } catch (_) {}
      reloadStudyAfterFilterChange();
    });
    document.querySelectorAll("[data-study-answer]").forEach((button) => {
      button.addEventListener("click", () => answerStudyCard(button));
    });
    $("study-set-size").addEventListener("change", refreshStudyPool);
    $("rapid-reveal-b").addEventListener("click", (event) => {
      document.querySelector(".study-variants").classList.add("reveal");
      event.currentTarget.hidden = true;
    });
    $("rapid-reveal-all").addEventListener("click", (event) => {
      $("study-answer-panel").classList.add("reveal-all");
      event.currentTarget.hidden = true;
    });
    $("rapid-again").addEventListener("click", () => {
      refreshStudyPool();
      scrollToPanelCard($("study-card"));
    });
    $("rapid-to-standard").addEventListener("click", () => {
      $("study-view").value = "standard";
      $("rapid-summary").hidden = true;
      updateStudyViewControls();
      refreshStudyPool();
      scrollToPanelCard($("study-card"));
    });
    document.addEventListener("keydown", handleStudyShortcut);
  }

  // 高速○×はキーボードで解けるようにする。入力中と修飾キー付きは無視する
  function handleStudyShortcut(event) {
    if (!isRapidStudyView()) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target;
    if (target && (target.tagName === "INPUT" || target.tagName === "SELECT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
    if ($("panel-study").hidden) return;
    const key = event.key;
    if (!state.studyAnswered && (key === "ArrowLeft" || key === "f" || key === "F")) {
      const button = document.querySelector('[data-study-answer="true"]');
      if (button && !button.disabled) { event.preventDefault(); answerStudyCard(button); }
      return;
    }
    if (!state.studyAnswered && (key === "ArrowRight" || key === "j" || key === "J")) {
      const button = document.querySelector('[data-study-answer="false"]');
      if (button && !button.disabled) { event.preventDefault(); answerStudyCard(button); }
      return;
    }
    if (state.studyAnswered && (key === " " || key === "Enter")) {
      event.preventDefault();
      showNextStudyCard();
    }
  }

  async function setupStudy(cardError) {
    $("study-loading").hidden = true;
    if (cardError || !state.studyDecks.length) {
      $("study-error").hidden = false;
      $("study-storage-status").textContent = "学習カードAPIを利用できません";
      $("study-storage-status").className = "study-storage error";
      if (cardError) console.warn("学習カードだけ読み込めませんでした", cardError);
      return;
    }

    state.cardApiAvailable = true;
    const subjectCatalog = state.subjects.length
      ? state.subjects
      : uniqueSorted(state.studyDecks.map((item) => item.subjectId)).map((id) => ({ id, label: id }));
    subjectCatalog.forEach((subject) => {
      if (!subject || !subject.id) return;
      const label = subject.label || subject.id;
      const points = SUBJECT_POINTS[subject.id];
      // 配点を出す。行政法112点・基礎法学8点のような差が見えないと、
      // どこへ時間を使うべきかが選ぶ瞬間に分からない。
      $("study-subject").appendChild(make(
        "option",
        { value: subject.id },
        points ? label + "（" + points.total + "点）" : label
      ));
    });
    refreshStudyTopicOptions();
    renderStudySubjectPoints();
    state.cardPendingAttempts = loadCardPendingAttempts();
    await loadCardProgress();
    rebuildCardProgress();
    updateStudyViewControls();
    refreshStudyPool();
    scheduleCardPendingSync();
  }

  function isWeaknessStudyView() {
    return $("study-view").value === "weakness";
  }

  function isRapidStudyView() {
    return $("study-view").value === "rapid";
  }

  function isPickedStudyView() {
    return $("study-view").value === "picked";
  }

  function updateStudyViewControls() {
    const weakness = isWeaknessStudyView();
    const rapid = isRapidStudyView();
    const picked = isPickedStudyView();
    $("study-scope").disabled = weakness || picked;
    $("study-set-field").hidden = !rapid;
    $("study-key-hint").hidden = !rapid;
    $("panel-study").classList.toggle("rapid-view", rapid);
    if (!rapid) {
      stopStudyTimer();
      $("study-timer").hidden = true;
      $("rapid-summary").hidden = true;
    }
    $("study-mode-note").textContent = picked
      ? "指定したカードだけを、渡された順に出します（" + (state.pickedLabel || "指定") + "）。科目・分野・出題範囲の絞り込みは使いません。回答はふつうどおり記録し、今日の学習の期日にも反映します。終わったら学習ビューを「通常」に戻してください。"
      : weakness
      ? "苦手・要観察では、同じカードIDの回答から要観察・苦手だけを表示します。2回連続で正解して「回復中」になった問題は、このビューから外れます。"
      : rapid
        ? "高速○×では、Aの本試験文だけを見て即答します。1問10秒が目安です。迷ったらBを開いてかまいませんが、時間は計り続けます。習得済みの判定は通常ビューと同じです。"
        : "おまかせでは、正解が不正解より3回多くなった「習得済み」と、自分で押した「絶対覚えた」を出題から外します。「全問題を出す」にすれば、そのどちらも含めて全部出ます。解除は「卒業済みだけ」の一覧からできます。";
    renderStudyViewSummary();
  }

  function rapidSetSize() {
    const value = Number($("study-set-size").value);
    return Number.isFinite(value) && value > 0 ? value : 0;
  }

  // 高速○×の1問ごとの経過時間。0.1秒ごとに書き換える
  function startStudyTimer() {
    stopStudyTimer();
    const node = $("study-timer");
    node.hidden = !isRapidStudyView();
    if (node.hidden) return;
    node.textContent = "0.0秒";
    node.className = "study-timer";
    state.studyTimerId = window.setInterval(() => {
      if (state.studyStartedAt === null) return;
      const seconds = (performance.now() - state.studyStartedAt) / 1000;
      node.textContent = seconds.toFixed(1) + "秒";
      node.className = "study-timer" + (seconds > RAPID_TARGET_SECONDS * 1.5 ? " over" : seconds > RAPID_TARGET_SECONDS ? " warn" : "");
    }, 100);
  }

  function stopStudyTimer() {
    if (state.studyTimerId !== null) {
      window.clearInterval(state.studyTimerId);
      state.studyTimerId = null;
    }
  }

  function flashStudyResult(isCorrect) {
    if (!isRapidStudyView()) return;
    const node = $("study-flash");
    node.textContent = isCorrect ? "○" : "×";
    node.className = "study-flash";
    void node.offsetWidth;
    node.className = "study-flash show " + (isCorrect ? "correct" : "wrong");
  }

  function renderRapidSummary() {
    const log = state.rapidLog;
    const correct = log.filter((entry) => entry.correct).length;
    const slow = log.filter((entry) => entry.ms !== null && entry.ms > RAPID_TARGET_SECONDS * 1000).length;
    const samples = log.map((entry) => entry.ms).filter((value) => value !== null).sort((left, right) => left - right);
    const median = samples.length
      ? (samples.length % 2 ? samples[(samples.length - 1) / 2] : Math.round((samples[samples.length / 2 - 1] + samples[samples.length / 2]) / 2))
      : null;
    $("rapid-summary-count").textContent = log.length;
    $("rapid-summary-accuracy").textContent = log.length ? Math.round(correct / log.length * 100) + "%" : "—";
    $("rapid-summary-median").textContent = secondsLabel(median);
    $("rapid-summary-slow").textContent = slow;
    $("rapid-summary-note").textContent = !log.length
      ? "このセットでは回答がありませんでした。"
      : slow
        ? "時間がかかった問題は、覚えていても本番では迷います。下の問題をもう一度見ておくと効きます。"
        : "すべて10秒以内でした。この調子なら本試験の時間配分に余裕が持てます。";
    const review = log
      .filter((entry) => !entry.correct || (entry.ms !== null && entry.ms > RAPID_TARGET_SECONDS * 1000))
      .slice(0, 12)
      .map((entry) => {
        const row = make("button", { className: "rapid-review-item", type: "button" });
        row.appendChild(make("strong", {}, entry.subtopic || entry.cardId));
        const meta = make("span");
        meta.appendChild(make("b", { className: entry.correct ? "ok" : "ng" }, entry.correct ? "正解" : "不正解"));
        meta.appendChild(make("i", {}, secondsLabel(entry.ms)));
        row.appendChild(meta);
        row.addEventListener("click", () => openRelatedStudyCard(entry.cardId));
        return row;
      });
    $("rapid-summary-review").replaceChildren(...review);
    $("rapid-summary").hidden = false;
    $("study-card").hidden = true;
    requestAnimationFrame(() => $("rapid-summary-title").focus({ preventScroll: true }));
  }

  function renderStudyViewSummary() {
    const node = $("study-view-summary");
    if (!state.weaknessAnalysis.available) {
      node.textContent = "現在は通常ビューのみ利用できます";
      return;
    }
    const summary = state.weaknessAnalysis.summary || {};
    node.textContent = "復習対象 " + safeCount(summary.targetCount) + "問・最新回答まで反映";
  }

  function refreshStudyTopicOptions() {
    const subject = $("study-subject").value;
    const topics = uniqueSorted(
      state.studyDecks
        .filter((item) => subject === "all" || item.subjectId === subject)
        .map((item) => item.topic)
    );
    $("study-topic").replaceChildren(make("option", { value: "all" }, "すべて"));
    populateSelect($("study-topic"), topics, identity);
  }

  async function loadCardProgress() {
    try {
      const snapshot = await fetchJson(API + "/card-progress");
      state.cardServerProgress = normalizeCardProgress(snapshot);
      state.cardStorageMode = "server";
      setCardStorageStatus("サーバーに保存", "saved");
    } catch (error) {
      state.cardServerProgress = {};
      state.cardStorageMode = "pending";
      setCardStorageStatus("履歴は一時保存・あとで再送", "pending");
      console.warn("学習カードの履歴だけ読み込めませんでした", error);
    }
  }

  function getStudyTopicCards() {
    const subject = $("study-subject").value;
    const topic = $("study-topic").value;
    const kind = $("study-kind").value;
    const words = studySearchWords();
    const recentSince = studyRecentSince();
    return state.studyDecks.filter((item) =>
      (subject === "all" || item.subjectId === subject) &&
      (topic === "all" || item.topic === topic) &&
      // 覚えるしかないもの（数字・宛先・列挙・分類・判例の結論）と、
      // 考えれば導けるものを分ける。8月は暗記ものだけを回す使い方をする。
      // 既定へ倒さない。分類の無いカードは古いbundleなので、暗記ものへ混ぜない。
      (kind === "all" || item.learningType === kind) &&
      // 頻出度は「このラベル以上」で絞る。時間が足りない時に上位から固めるため。
      matchesStudyFrequency(item) &&
      matchesStudyEasy(item) &&
      matchesStudyRecent(item, recentSince) &&
      matchesStudySearch(item, words)
    );
  }

  // 選んでいる科目の配点の内訳を出す。全科目なら合格基準そのものを出す。
  function renderStudySubjectPoints() {
    const host = $("study-subject-points");
    if (!host) return;
    const points = SUBJECT_POINTS[$("study-subject").value];
    if (!points) {
      host.replaceChildren(
        document.createTextNode("本試験300点満点。合格は総得点180点・法令等122点・基礎知識24点。"),
        make("a", { href: "score-plan-2027.html" }, "得点設計を見る")
      );
      return;
    }
    host.replaceChildren(
      document.createTextNode(points.total + "点 ＝ " + points.detail + "。"),
      make("a", { href: "score-plan-2027.html" }, "得点設計を見る")
    );
  }

  // 「集中が切れた時」（2026-11-02に利用者が依頼）。重点のカードのうち、疲れていても読める問題文だけに絞る。
  // 文の長さと読点と人物記号で機械的に選び、それでも読みにくいものを全候補を読んで EASY_READ_EXCLUDE で外した。
  // カード正本とbundleには書かない。重点の印は科目別マップが正本（cardPriority）。
  const EASY_READ = { maxChars: 70, maxCommas: 3, maxParties: 1 };
  const EASY_READ_EXCLUDE = new Set([
    "con-academic-freedom-001",
    "gk-pip-public-private-001",
    "gyo-aps-hearing-report-001",
    "gyo-litigation-invalidity-subsidiarity-001",
    "gyo-litigation-no-provisional-disposition-001",
    "gyo-local-autonomous-affairs-001",
    "gyo-local-ordinance-direct-request-001",
    "gyo-written-h30-duty-inaction-001",
    "gyo-written-r7-decision-defect-001",
    "min-general-assistance-consent-agency-001",
    "min-general-unauthorized-agency-succession-001",
    "min-security-movables-sale-preference-third-party-001"
  ]);

  function studyEasyOn() {
    return $("study-easy").value === "on";
  }

  function isEasyReadCard(item) {
    if (EASY_READ_EXCLUDE.has(studyCardId(item))) return false;
    const text = stripMarkup((item.variants || {}).a || "");
    const parties = new Set(text.match(/(?<![A-Za-zＡ-Ｚ])[A-ZＡ-Ｚ](?![A-Za-zＡ-Ｚ])|[甲乙丙丁]/g) || []);
    return text.length <= EASY_READ.maxChars
      && (text.match(/、/g) || []).length <= EASY_READ.maxCommas
      && parties.size <= EASY_READ.maxParties;
  }

  function isEasyFocusCard(item) {
    const entry = cardPriority.get(studyCardId(item));
    return Boolean(entry) && entry.prio === "重点" && isEasyReadCard(item);
  }

  function matchesStudyEasy(item) {
    return !studyEasyOn() || isEasyFocusCard(item);
  }

  // 「今日の学習」はサーバーが全カードから枠を配るので、あとから絞ると枚数が大きく減って見える。
  // このモードの間は選べないようにし、選んでいたら「おまかせ」へ移す（回答は同じように期日へ反映される）。
  function syncStudyEasyControls() {
    const on = studyEasyOn();
    syncTodayScopeOption();
    if (on && $("study-scope").value === "today") {
      $("study-scope").value = "review";
      $("study-pace-row").hidden = true;
    }
    if (!on) {
      $("study-easy-summary").textContent = "問題文が短く、人物記号（A・B）が出てこない重点カードだけを出します。";
      return;
    }
    const total = state.studyDecks.filter(isEasyFocusCard).length;
    $("study-easy-summary").textContent = "全科目で" + total + "枚が該当します。「今日の学習」とは併用できません。";
  }

  // 「最近解いたカード」（2026-11-06に利用者が依頼）。寝る前に、その日に解いたカードをもう一度回すため。
  // 直近◯時間（既定24、数字で変えられる）に1回でも回答したカードだけを出す。「答えを見る」だけのカードは回答の記録が無いので入らない。
  // 時刻は回答の記録の lastAnsweredAt（未送信の回答も含む）。
  // 出題範囲とは重ねる（2026-11-06に利用者が依頼）：おまかせ＝卒業済みを外す、全問題＝全部、卒業済みだけ＝卒業済みだけ。
  // 「今日の学習」はサーバーが組んだ並びなので併用しない。
  const STUDY_RECENT_HOURS_KEY = "gyousei-lab:studyRecentHours";
  const STUDY_RECENT_DEFAULT_HOURS = 24;
  const STUDY_RECENT_MAX_HOURS = 720;

  function studyRecentOn() {
    return $("study-recent").value === "on";
  }

  function normalizeStudyRecentHours(value) {
    const hours = Number(value);
    if (!Number.isFinite(hours) || hours <= 0) return null;
    return Math.min(STUDY_RECENT_MAX_HOURS, hours);
  }

  function storedStudyRecentHours() {
    let saved = null;
    try { saved = localStorage.getItem(STUDY_RECENT_HOURS_KEY); } catch (_) {}
    return normalizeStudyRecentHours(saved) || STUDY_RECENT_DEFAULT_HOURS;
  }

  function studyRecentHours() {
    return normalizeStudyRecentHours($("study-recent-hours").value);
  }

  // 絞り込みの起点（この時刻より後に回答したカード）。使わないときは null。
  // 時間の欄が空や0のあいだは、最後に覚えた値（なければ24）で数える。
  function studyRecentSince() {
    if (!studyRecentOn()) return null;
    const hours = studyRecentHours() || storedStudyRecentHours();
    return Date.now() - hours * 3600 * 1000;
  }

  function cardAnsweredSince(item, since) {
    const at = Date.parse(getCardProgress(studyCardId(item)).lastAnsweredAt || "");
    return Number.isFinite(at) && at >= since;
  }

  function matchesStudyRecent(item, since) {
    return since === null || cardAnsweredSince(item, since);
  }

  function studyRecentLabel() {
    const hours = studyRecentHours() || storedStudyRecentHours();
    return "直近" + hours + "時間";
  }

  function syncStudyRecentControls() {
    if (!studyRecentOn()) {
      $("study-recent-summary").textContent = "直近◯時間に1回でも回答したカードだけを出します。卒業済みを外すかは出題範囲で選びます。寝る前の見直し用です。";
      return;
    }
    const since = studyRecentSince();
    const total = state.studyDecks.filter((item) => cardAnsweredSince(item, since)).length;
    $("study-recent-summary").textContent = "全科目で" + total + "枚が該当します。卒業済みも出すなら出題範囲を「全問題を出す」に。「今日の学習」とは併用できません。";
  }

  // 「今日の学習」は「集中が切れた時」「最近解いたカード」のどちらとも併用しない。
  function syncTodayScopeOption() {
    $("study-scope").querySelector('option[value="today"]').disabled = studyEasyOn() || studyRecentOn();
  }

  function onStudyRecentChanged() {
    // 「今日の学習」はサーバーが組んだ並びなので併用しない。選んでいたら「おまかせ」へ戻す。
    if (studyRecentOn() && $("study-scope").value === "today") {
      $("study-scope").value = "review";
      $("study-pace-row").hidden = true;
    }
    syncTodayScopeOption();
    syncStudyRecentControls();
    updateStudyViewControls();
    reloadStudyAfterFilterChange();
  }

  function matchesStudyFrequency(item) {
    const floor = studyFrequencyFloor();
    if (floor < 0) return true;
    const label = (item.frequency || {}).label;
    return FREQUENCY_RANK.indexOf(label) >= floor;
  }

  function studySearchWords() {
    return String($("study-search").value || "")
      .split(/\s+/)
      .map(normalizeText)
      .filter(Boolean);
  }

  // カードID・論点名・A/B/C・解説・⑥⑦⑨・⑤の肢まで一続きの文字列にして探す
  function studySearchHaystack(item) {
    const cardId = studyCardId(item);
    const cached = state.studySearchIndex.get(cardId);
    if (cached !== undefined) return cached;
    const variants = item.variants || {};
    const explanations = item.explanations || {};
    const deep = explanations.deepDive || {};
    const parts = [
      cardId, item.category, item.topic, item.subtopic,
      variants.a, variants.b, variants.bCasual, variants.c,
      item.correction, item.memoryPoint,
      explanations.normal, deep.background, deep.trap, deep.example, explanations.commonSense,
      item.frequency && item.frequency.label
    ];
    (item.crossFieldComparisons || []).forEach((comparison) => {
      parts.push(comparison.title, comparison.explanation, comparison.memoryCue);
    });
    if (item.comparisonTable) {
      parts.push(item.comparisonTable.title, item.comparisonTable.memoryCue);
      (item.comparisonTable.rows || []).forEach((row) => {
        parts.push(row.label, row.article, row.rule, row.conclusion);
      });
    }
    (item.learnerQa || []).forEach((entry) => {
      parts.push(entry.question, entry.answer);
    });
    (item.relatedPastQuestions || []).forEach((ref) => {
      const evidence = state.evidenceById.get(ref.choiceId);
      if (evidence) parts.push(evidence.statementText, evidence.eraYear);
    });
    const haystack = normalizeText(stripMarkup(parts.filter(Boolean).join(" ")));
    state.studySearchIndex.set(cardId, haystack);
    return haystack;
  }

  function matchesStudySearch(item, words) {
    if (!words.length) return true;
    const haystack = studySearchHaystack(item);
    return words.every((word) => haystack.includes(word));
  }

  function renderStudySearchSummary() {
    const words = studySearchWords();
    const node = $("study-search-summary");
    if (!words.length) {
      node.textContent = "空欄なら絞り込みません。空白で区切るとすべてを含むカードを探します。";
      return;
    }
    const hits = state.studyDecks.filter((item) => matchesStudySearch(item, words)).length;
    node.textContent = hits
      ? "全科目で " + hits + "件が該当（科目・分野の絞り込みも同時に効きます）"
      : "該当なし。語を減らすか、別の言い方で探してください。";
  }

  // 高速○×は、途中で習得済みになってもセットの中身が入れ替わらないよう最初に固定する
  function buildRapidQueue() {
    const cards = getStudyTopicCards();
    const pool = studyScopePool(cards);
    const order = $("study-order").value;
    let ordered;
    if (order === "weak") ordered = pool.slice().sort((left, right) => studyWeaknessScore(right) - studyWeaknessScore(left));
    else if (order === "random") ordered = shuffleCards(pool);
    else ordered = pool.slice();
    const size = rapidSetSize();
    state.rapidQueue = (size ? ordered.slice(0, size) : ordered).map(studyCardId);
    state.rapidLog = [];
    $("rapid-summary").hidden = true;
  }

  function shuffleCards(cards) {
    const copy = cards.slice();
    for (let index = copy.length - 1; index > 0; index -= 1) {
      const swap = Math.floor(Math.random() * (index + 1));
      [copy[index], copy[swap]] = [copy[swap], copy[index]];
    }
    return copy;
  }

  function getFilteredStudyCards() {
    if (isPickedStudyView()) return pickedStudyCards();
    const cards = getStudyTopicCards();
    if (isRapidStudyView()) {
      return state.rapidQueue.map((id) => state.studyById.get(id)).filter(Boolean);
    }
    if (isWeaknessStudyView()) {
      // 弱点ビューはおまかせと同じ自動出題側なので「絶対覚えた」を除外する。
      // 手動で全件を復習したい場合は通常ビューの「全問題を出す」を使う。
      return cards
        .filter((item) => state.weaknessTargets.has(studyCardId(item)) && !isStudyCertain(item))
        .sort((left, right) => {
          const leftTarget = state.weaknessTargets.get(studyCardId(left));
          const rightTarget = state.weaknessTargets.get(studyCardId(right));
          return safeCount(rightTarget && rightTarget.priority) - safeCount(leftTarget && leftTarget.priority);
        });
    }
    return studyScopePool(cards);
  }

  // 指定したカードは絞り込みを通さない。渡された全部を、渡された順に出す。
  function pickedStudyCards() {
    return state.pickedCardIds.map((id) => state.studyById.get(id)).filter(Boolean);
  }

  function refreshStudyPool() {
    if (isRapidStudyView()) buildRapidQueue();
    state.studyFiltered = getFilteredStudyCards();
    state.studyIndex = 0;
    state.studyCurrent = state.studyFiltered[0] || null;
    renderStudySearchSummary();
    renderStudyScopeSummary();
    renderStudyGraduatedList();
    renderStudyCard();
  }

  function renderStudyScopeSummary() {
    if (isPickedStudyView()) {
      $("study-scope-summary").textContent = "指定したカード " + pickedStudyCards().length + "枚";
      return;
    }
    const cards = getStudyTopicCards();
    if (isRapidStudyView()) {
      const done = state.rapidLog.length;
      const total = state.rapidQueue.length;
      $("study-scope-summary").textContent = total
        ? "このセット " + done + " / " + total + "問"
        : "出題できる問題がありません";
      $("study-set-summary").textContent = "1問" + RAPID_TARGET_SECONDS + "秒が目安です。";
      return;
    }
    if (isWeaknessStudyView()) {
      const targets = cards
        .map((item) => state.weaknessTargets.get(studyCardId(item)))
        .filter(Boolean);
      const weak = targets.filter((target) => target.status === "weak").length;
      const watch = targets.filter((target) => target.status === "watch").length;
      $("study-scope-summary").textContent =
        "復習対象 " + targets.length + "問 / 苦手 " + weak + "・要観察 " + watch;
      return;
    }
    if (studyRecentOn()) {
      const recentScope = $("study-scope").value;
      const recentTarget = studyScopePool(cards).length;
      const graduatedCount = cards.filter(isStudyGraduated).length;
      $("study-scope-summary").textContent = studyRecentLabel() + "に解いたカード " + cards.length + "問のうち、"
        + (recentScope === "all" ? "全部の " + recentTarget + "問を出します（卒業済み " + graduatedCount + " も含む）"
          : recentScope === "graduated" ? "卒業済みの " + recentTarget + "問を出します"
          : "卒業済み " + graduatedCount + " を外した " + recentTarget + "問を出します");
      return;
    }
    const scope = $("study-scope").value;
    if (scope === "today") {
      if (state.todayQueueError) {
        $("study-scope-summary").textContent = "今日の学習を取得できませんでした（" + state.todayQueueError + "）";
        return;
      }
      const counts = state.todayQueueCounts;
      if (!counts) {
        $("study-scope-summary").textContent = "今日の学習を組み立てています…";
        return;
      }
      const next = state.todayQueueNextDueAt
        ? "／次の期日 " + new Date(state.todayQueueNextDueAt).toLocaleString("ja-JP", { dateStyle: "short", timeStyle: "short" })
        : "";
      // 選んだ枚数と、残っている枚数を分けて出す。残りは翌日以降へ回る。
      const restDue = Math.max(0, counts.due - (counts.selectedDue || 0));
      const restNew = Math.max(0, counts.new - (counts.selectedNew || 0));
      const due = counts.selectedDue || 0;
      const fresh = counts.selectedNew || 0;
      // 期日ぎれが新規より多い日は、溜まっていた復習を片づける日だと伝える。
      const why = due > fresh
        ? "／期日ぎれが溜まっています。片づければ翌日から減ります"
        : "";
      $("study-scope-summary").textContent =
        TODAY_PACE[todayPace()].label + "：今日 " + counts.selected + "枚"
        + "（期日の復習 " + due + " ＋ はじめて " + fresh + "）"
        + "／待ち 復習" + restDue + "・はじめて" + restNew + next + why;
      return;
    }
    const mastered = cards.filter(isStudyMastered).length;
    const certain = cards.filter(isStudyCertain).length;
    const graduated = cards.filter(isStudyGraduated).length;
    const target = studyScopePool(cards).length;
    if (scope === "graduated") {
      $("study-scope-summary").textContent =
        "卒業済み " + target + "問（習得済み " + mastered + "・絶対覚えた " + certain + "）";
    } else if (scope === "all") {
      $("study-scope-summary").textContent =
        "出題対象 " + target + "問（習得済み " + mastered + "・絶対覚えた " + certain + " も含む）";
    } else {
      $("study-scope-summary").textContent =
        "出題対象 " + target + "問 / 習得済み " + mastered + "・絶対覚えた " + certain + " / 全" + cards.length + "問";
    }
  }

  function renderStudyEmpty() {
    const cards = getStudyTopicCards();
    const weakness = isWeaknessStudyView();
    const review = $("study-scope").value === "review";
    const topicSelected = $("study-topic").value !== "all" || $("study-subject").value !== "all";
    const searching = studySearchWords().length > 0;
    const graduatedScope = $("study-scope").value === "graduated";
    const allMastered = cards.length && cards.every(isStudyGraduated);
    $("study-empty").hidden = false;
    $("study-show-all").hidden = (!review && !weakness) || !cards.length;
    $("study-show-all").textContent = weakness ? "通常ビューで全問題を見る" : "全問題モードで復習する";
    $("study-show-all-topics").hidden = !topicSelected;
    $("study-clear-search").hidden = !searching;
    $("study-clear-frequency").hidden = studyFrequencyFloor() < 0;
    $("study-clear-easy").hidden = !studyEasyOn();
    $("study-clear-recent").hidden = !studyRecentOn();
    if (studyRecentOn()) {
      const since = studyRecentSince();
      const any = state.studyDecks.some((item) => cardAnsweredSince(item, since));
      const recentScope = $("study-scope").value;
      $("study-empty-title").textContent = cards.length
        ? studyRecentLabel() + "に解いたカードは、いまの出題範囲から外れています"
        : studyRecentLabel() + "に解いたカードがありません";
      $("study-empty-message").textContent = cards.length
        ? (recentScope === "graduated"
          ? "この" + cards.length + "枚に卒業済みのカードはありません。出題範囲を「おまかせ」か「全問題を出す」にしてください。"
          : "この" + cards.length + "枚はすべて卒業済み（習得済みか「絶対覚えた」）です。もう一度解くなら、出題範囲を「全問題を出す」にしてください。")
        : any
        ? "ほかの絞り込み（科目・分野・種類・頻出度・集中が切れた時・検索語）と重なって0枚です。絞り込みを広げてください。"
        : "この時間内に回答したカードがありません。時間の数字を大きくするか、このモードをやめてください（「答えを見る」だけのカードは回答に数えません）。";
    } else if (studyEasyOn()) {
      // 全部習得した場合と、ほかの絞り込みと重なって0枚になった場合をまとめて案内する。
      $("study-empty-title").textContent = "読みやすい重点カードが残っていません";
      $("study-empty-message").textContent = cards.length
        ? "いまの条件の" + cards.length + "枚はすべて習得済みか「絶対覚えた」です。もう一度解くなら、出題範囲を「全問題を出す」に変えてください。"
        : "ほかの絞り込み（科目・分野・種類・頻出度・検索語）と重なって0枚です。絞り込みを広げるか、このモードをやめてください。";
    } else if (studyFrequencyFloor() >= 0 && !cards.length) {
      // 頻出度で絞った結果ゼロ枚になったときは、そこが原因だと分かるようにする。
      // 「この科目にカードが無い」と読み違えると、作ったはずの論点を探しに行ってしまう。
      $("study-empty-title").textContent = "この頻出度に合うカードがありません";
      $("study-empty-message").textContent =
        "「" + $("study-frequency-level").value + "」以上のカードが、いまの科目・分野にありません。"
        + "頻出度を「すべて」に戻すか、科目を広げてください。"
        + "民法・憲法・商法には「最頻出」のカードがありません。";
    } else if (searching && !cards.length) {
      $("study-empty-title").textContent = "この言葉に合うカードがありません";
      $("study-empty-message").textContent = "語を減らすか、科目・分野を「すべて」に戻すと見つかることがあります。カードIDでも探せます。";
    } else if (searching && cards.length && !weakness) {
      // 検索は当たっているのに出題されない場合。「見つからない」と誤解しないよう、
      // 何枚が卒業・絶対覚えたで外れているのかを名前を挙げて伝える。
      const certain = cards.filter(isStudyCertain);
      const graduated = cards.filter((item) => isStudyGraduated(item) && !isStudyCertain(item));
      const hidden = [...certain, ...graduated];
      const names = hidden.slice(0, 3).map(studyCardId).join("・");
      const reason = certain.length && graduated.length ? "「絶対覚えた」と習得済み"
        : certain.length ? "「絶対覚えた」" : "習得済み";
      $("study-empty-title").textContent = hidden.length
        ? "見つかりましたが、いまの出題範囲から外れています"
        : "この条件では出題できるカードがありません";
      $("study-empty-message").textContent = hidden.length
        ? `${cards.length}枚が検索に一致しましたが、${reason}なので出題されません（${names}${hidden.length > 3 ? " ほか" : ""}）。出題範囲を「全問題を出す」にすると解けます。「卒業済みだけ」からは1枚ずつ解除できます。`
        : "出題範囲を「全問題を出す」に変えるか、科目・分野を「すべて」に戻してください。";
    } else if (isRapidStudyView()) {
      $("study-empty-title").textContent = "高速○×に出せる問題がありません";
      $("study-empty-message").textContent = "この条件では未習得の問題が残っていません。出題範囲を「全問題を出す」に変えるか、科目・分野を広げてください。";
    } else if (weakness && !state.weaknessAnalysis.available) {
      $("study-empty-title").textContent = "弱点分析を読み込めませんでした";
      $("study-empty-message").textContent = "通常ビューはそのまま利用できます。少し待って再読み込みしてください。";
    } else if (weakness && topicSelected) {
      $("study-empty-title").textContent = "この分野に復習対象はありません";
      $("study-empty-message").textContent = "科目・分野を「すべて」に戻すか、通常ビューで学習を続けられます。";
    } else if (weakness) {
      $("study-empty-title").textContent = "現在、復習対象の苦手はありません";
      $("study-empty-message").textContent = "通常ビューで回答すると、要観察・苦手・回復中が自動更新されます。";
    } else if (graduatedScope) {
      $("study-empty-title").textContent = "卒業済みの問題はまだありません";
      $("study-empty-message").textContent = "正解が不正解より3回多くなると習得済みになります。回答後の「絶対覚えた」を押した問題もここに入ります。";
    } else if (review && allMastered && topicSelected) {
      $("study-empty-title").textContent = "この分野の問題はすべて習得済みです";
      $("study-empty-message").textContent = "全問題モードで復習するか、科目・分野を「すべて」に戻すと続けられます。";
    } else if (review && allMastered) {
      $("study-empty-title").textContent = "全問題を習得しています";
      $("study-empty-message").textContent = "全問題モードなら、履歴を残したままもう一度解けます。";
    } else {
      $("study-empty-title").textContent = "この条件に合う問題がありません";
      $("study-empty-message").textContent = "出題範囲または分野を変更してください。";
    }
  }

  function renderStudyCard() {
    const item = state.studyCurrent;
    $("study-card").hidden = !item;
    $("study-empty").hidden = Boolean(item);
    if (!item) {
      renderStudyEmpty();
      return;
    }

    const variants = item.variants || {};
    state.studyAnswered = false;
    state.studyRevealedOnly = false;
    state.studyShownAt = new Date().toISOString();
    state.studyStartedAt = performance.now();
    $("study-answer-panel").hidden = true;
    $("study-reveal").disabled = false;
    // 高速○×では出さない。次へ進む位置を回答数で数えているので、
    // 記録しない「答えを見る」を混ぜると同じカードから動かなくなる。
    $("study-reveal-row").hidden = isRapidStudyView();
    $("study-cross-field").hidden = true;
    $("study-save-status").textContent = "";
    $("study-save-status").className = "save-status";
    $("study-feedback").textContent = "";
    $("study-subtopic").textContent = item.subtopic || "";
    setCardIdLink("study", studyCardId(item));
    renderSourceLinks($("study-source-links"), item);
    renderStudyMarkControls(item);
    state.studyLastAttemptId = null;
    renderStudyFrequency(item);
    // 「今日の学習」は、期日ぎれの復習と、はじめてのカードの合計になる。
    // 分母だけ出すと「はじめて6枚」を選んだのに19と出て理由が分からない。
    const counts = state.todayQueueCounts;
    const breakdown = $("study-scope").value === "today" && counts
      ? "（復習" + (counts.selectedDue || 0) + "・はじめて" + (counts.selectedNew || 0) + "）"
      : "";
    $("study-position").textContent =
      (state.studyFiltered.indexOf(item) + 1) + " / " + state.studyFiltered.length + breakdown;
    setRichText($("study-variant-a"), variants.a || "");
    setRichText($("study-variant-b"), variants.b || "");
    setRichText($("study-variant-b-casual"), variants.bCasual || variants.b || "");
    $("study-variant-b-style").textContent = variants.bCasualStyle || "やわらかくほどく";
    setRichText($("study-variant-c"), variants.c || "");
    state.studyCurrentKind = studyCardKind(item);
    renderStudyBadges(item);
    renderStudyHistory(item);
    $("study-flash").className = "study-flash";
    const rapid = isRapidStudyView();
    document.querySelector(".study-variants").classList.remove("reveal");
    $("study-answer-panel").classList.remove("reveal-all");
    $("rapid-reveal-b").hidden = !rapid;
    $("rapid-reveal-all").hidden = !rapid;
    document.querySelectorAll("[data-study-answer]").forEach((button) => {
      button.disabled = false;
      button.classList.remove("correct-answer", "selected-wrong");
    });
    renderStudyAnswerPreview();
    renderStudyHints(item);
    startStudyTimer();
  }

  // 解く前に答え（○×）を見せる設定。利用者が「答えを知った状態で解きたい」と決めた（2026-10-30）。
  // 既定はオン。端末ごとにlocalStorageへ持つ。回答の記録はふだんどおり行う。
  const STUDY_SHOW_ANSWER_KEY = "gyousei-lab:studyShowAnswer";

  function studyShowAnswerEnabled() {
    try { return localStorage.getItem(STUDY_SHOW_ANSWER_KEY) !== "off"; } catch (_) { return true; }
  }

  function renderStudyAnswerPreview() {
    const item = state.studyCurrent;
    const show = Boolean(item) && !state.studyAnswered && $("study-show-answer").checked;
    $("study-answer-preview").hidden = !show;
    // 読みのたすけ（assets/plain-words.js）の「型の印」は、回答した後か、答えを先に表示しているときだけ出す。
    $("study-card").toggleAttribute("data-pw-answered", Boolean(item) && (state.studyAnswered || $("study-show-answer").checked));
    if (show) $("study-answer-preview-label").textContent = studyTruthLabel(Boolean(item.correct));
    document.querySelectorAll("[data-study-answer]").forEach((button) => {
      button.classList.toggle("answer-hint", show && (button.dataset.studyAnswer === "true") === Boolean(item.correct));
    });
  }

  // カードの素になった過去問へ飛べるようにする。関連肢はすべて⑤側にリンクがあるので、
  // ここに出すのは「このカードがどの問題から作られたか」を示す1本だけにする。
  const ORIGIN_RELATIONSHIPS = ["provider-explanation-primary", "written-origin", "direct-topic"];

  function renderSourceLinks(node, item) {
    const refs = Array.isArray(item.sourceRefs) ? item.sourceRefs : [];
    const origins = refs.filter((ref) => ORIGIN_RELATIONSHIPS.includes(ref.relationship));
    const chosen = (origins.length ? origins : refs).slice(0, 1);
    const nodes = [];
    chosen.forEach((ref) => {
      const label = [ref.eraYear, ref.questionNumber ? "問" + ref.questionNumber : null, ref.choiceNumber ? "肢" + ref.choiceNumber : null].filter(Boolean).join(" ");
      // 旧10年（平成18〜27年度）は取得元の解説が無く、現行法での正誤をe-Govで確かめている。
      // 2026-10-24から合格道場の問題ページへのリンクも出すが、その印は残す
      const recheck = ref.sourceEra === "archive" ? "（現行法で再確認済み）" : ref.sourceEra === "exam_transcript" ? "（本試験の書き起こし）" : "";
      if (safeUrl(ref.providerUrl)) {
        nodes.push(make("a", { href: ref.providerUrl, className: "source-link", target: "_blank", rel: "noopener noreferrer" }, "元問題" + (label ? " " + label : "") + recheck + " ↗"));
      }
      // 公式PDFがある年度は、取得元と食い違っていないかを自分で確かめられるようにする
      if (safeUrl(ref.officialQuestionUrl)) {
        nodes.push(make("a", { href: ref.officialQuestionUrl, className: "source-link official", target: "_blank", rel: "noopener noreferrer" }, "公式PDF ↗"));
      }
      // URLが無い出典でも、どの年度のどの肢から作ったかは分かるようにする
      if (!safeUrl(ref.providerUrl) && !safeUrl(ref.officialQuestionUrl) && label) {
        nodes.push(make("span", { className: "source-link archive" }, "元問題 " + label + recheck));
      }
    });
    // 演習D案（民法・行政法など）に同じ論点の事例があれば、その章へ飛べるようにする。
    // D案の章は答え入りで読む作りだが、リンクの有無や章名から○×は割れない。
    (minpoDrillByCard.get(studyCardId(item)) || []).forEach((chapter) => {
      nodes.push(make("a", {
        href: chapter.dir + "/#mode=read&chapter=" + encodeURIComponent(chapter.id),
        className: "source-link drill"
      }, chapter.drillName + "：" + chapter.label + " →"));
    });
    node.replaceChildren(...nodes);
    node.hidden = !nodes.length;
  }

  // D案の正本（minpo-d/chapters.json など）の各問の cardId から、カード→章の対応を作る。
  // 行政法などの演習D案も同じ形なので、まとめて読む（2026-10-28）。
  // 読めなくても学習は止めない（リンクが出ないだけ）。
  const DRILLS = [
    { dir: "minpo-d", drillName: "民法演習D" },
    { dir: "gyosei-d", drillName: "行政法演習D" },
    { dir: "kenpo-d", drillName: "憲法演習D" },
    { dir: "shoho-d", drillName: "商法演習D" },
    { dir: "kiso-d", drillName: "基礎法学演習D" },
    { dir: "chishiki-d", drillName: "基礎知識演習D" }
  ];
  // 科目別マップ（static/*-map/content.md）の優先度「重点／抑えめ／捨て候補」を、解いているカードにも出す。
  // 正本はマップの content.md だけ。読み方は gyosei-map/app.js の parse() と同じ（枝の印を受け継ぎ、
  // 項目に書いた印が優先。1枚のカードが複数の項目にあれば高いほう）。読めなくても学習は止めない（印が出ないだけ）。
  const PRIORITY_MAPS = [
    { dir: "minpo-map", label: "民法" },
    { dir: "gyosei-map", label: "行政法" },
    { dir: "kenpo-map", label: "憲法" },
    { dir: "shoho-map", label: "商法・会社法" },
    { dir: "kiso-map", label: "基礎法学" },
    { dir: "chishiki-map", label: "基礎知識" }
  ];
  const PRIORITY_LABELS = {
    "重点": { rank: 3, className: "prio-focus", text: "◎重点", help: "残りの時間はまずここに使う" },
    "抑えめ": { rank: 2, className: "prio-light", text: "○抑えめ", help: "1周で済ませ、深追いしない" },
    "捨て候補": { rank: 1, className: "prio-skip", text: "△捨て候補", help: "重点と抑えめが終わってから" }
  };
  let cardPriority = new Map();

  function parseMapPriorities(text, map, out) {
    const tag = /\[(重点|抑えめ|捨て候補)\]/;
    let branch = "";
    let stack = [];
    text.replace(/<!--[\s\S]*?-->/g, "").split(/\r?\n/).forEach((line) => {
      let m;
      if ((m = line.match(/^#\s+(.+)$/))) {
        const own = m[1].match(tag);
        branch = own ? own[1] : "抑えめ";
        stack = [];
      } else if ((m = line.match(/^( *)-\s+(.+)$/)) && branch) {
        const depth = Math.floor(m[1].length / 2);
        stack.length = Math.min(stack.length, depth);
        const own = m[2].match(tag);
        const prio = own ? own[1] : (stack.length ? stack[stack.length - 1] : branch);
        stack.push(prio);
        (m[2].match(/\{[a-z0-9-]+\}/g) || []).forEach((ref) => {
          const id = ref.slice(1, -1);
          const before = out.get(id);
          if (!before || PRIORITY_LABELS[prio].rank > PRIORITY_LABELS[before.prio].rank) out.set(id, { prio, map });
        });
      }
    });
  }

  function loadCardPriorityIndex() {
    Promise.all(PRIORITY_MAPS.map((map) =>
      fetch(map.dir + "/content.md", { cache: "no-store" })
        .then((res) => {
          if (!res.ok) throw new Error("HTTP " + res.status);
          return res.text();
        })
        .then((text) => ({ map, text }))
        .catch((error) => {
          console.warn(map.label + "マップの優先度を読めませんでした", error);
          return null;
        })
    )).then((loaded) => {
      const out = new Map();
      loaded.filter(Boolean).forEach(({ map, text }) => parseMapPriorities(text, map, out));
      cardPriority = out;
      if (state.studyCurrent) renderStudyBadges(state.studyCurrent);
      if (studyEasyOn()) {
        syncStudyEasyControls();
        refreshStudyPool();
      }
    });
  }

  // カードを解く画面に、法律家の常識（simple-rules）と絞り込みテクニック（technique）のうち、
  // そのカードで使えるものだけを、「この問題でどう当てはまるか」と一緒に出す（2026-11-01に利用者が依頼。答えが分かってもよい）。
  // 正本は assets/card-hints.json（全カードを全文で読んで手で書いた）。カード正本やbundleには書かない。
  // 常識の説明文は simple-rules/content.md から引き、全文を出す。語は technique/word-signals.json の本表の語が
  // 問題文に一致したときに出す（wordsOff で文脈が違うものを止める）。読めなければ欄が出ないだけで、学習は止めない。
  const HINT_WORD_LIMIT = 2;
  const HINT_RULE_TABLES = {
    sense: { text: "考え方", field: "使い方" },
    ok: { text: "言い切ってよい", field: "解説" },
    ng: { text: "言い切るとだめ", field: "解説" }
  };
  const HINT_SUBJECT_NAMES = {
    "administrative-law": "行政法",
    "civil-law": "民法",
    "constitutional-law": "憲法",
    "commercial-law": "商法・会社法",
    "general-knowledge": "基礎知識",
    "legal-foundations": "基礎法学"
  };
  // 数字の覚え方の仕分け（numbers/#sorting と同じ4つ）。
  const HINT_NUMBER_SORTS = {
    exact: "★ 数字まで正確に覚える数字です。",
    effect: "○ 数字は感覚でよく、そのあと何が起きるかを覚えます。",
    exists: "△ その制度に数字（期間・人数など）があるか無いかを覚えます。",
    skip: "× 数字ページでは覚えない側に入れた数字です。このカードを解く分だけ押さえます。"
  };
  let cardHints = { rules: new Map(), cards: {}, kinds: {}, words: [], hitokoto: {} };
  // 本文の「平成20年問14」を合格道場の問題ページへ結ぶ（2026-11-09に利用者が依頼）。
  // 表は simple-rules/exam-links.json（20年分）。表に無い問（令和8年度など）は文字のまま。
  let pastExamLinks = {};
  const PAST_EXAM_REF = /(平成(?:元|\d+)年|令和(?:元|\d+)年)度?問(\d+)/g;
  function pastExamNodes(text) {
    const source = String(text);
    const nodes = [];
    let last = 0;
    let match;
    PAST_EXAM_REF.lastIndex = 0;
    while ((match = PAST_EXAM_REF.exec(source)) !== null) {
      const url = pastExamLinks[match[1] + "問" + match[2]];
      if (!url || !PAST_EXAM_URL.test(url)) continue;
      if (match.index > last) nodes.push(document.createTextNode(source.slice(last, match.index)));
      nodes.push(make("a", { href: url, target: "_blank", rel: "noopener noreferrer", className: "past-exam-ref" }, match[0]));
      last = match.index + match[0].length;
    }
    if (!nodes.length) return [document.createTextNode(source)];
    if (last < source.length) nodes.push(document.createTextNode(source.slice(last)));
    return nodes;
  }
  // 表を読み込む前に描いた本文にも、あとからリンクを付ける。リンク・ボタン・入力欄の中は触らない。
  function linkifyPastExams(root) {
    if (!root || !Object.keys(pastExamLinks).length) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => {
        if (node.parentElement && node.parentElement.closest("a, button, textarea, input, select, script, style")) return NodeFilter.FILTER_REJECT;
        PAST_EXAM_REF.lastIndex = 0;
        return PAST_EXAM_REF.test(node.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
    });
    const targets = [];
    while (walker.nextNode()) targets.push(walker.currentNode);
    targets.forEach((node) => {
      const nodes = pastExamNodes(node.nodeValue);
      if (nodes.length > 1) node.replaceWith(...nodes);
    });
  }

  function parseSimpleRules(text) {
    const out = new Map();
    const field = /^\s*(?:-\s+)?(概念|解説|使い方)\s*::\s*(.*)$/;
    let table = "";
    let item = null;
    text.replace(/<!--[\s\S]*?-->/g, "").split(/\r?\n/).forEach((line) => {
      const top = line.match(/^#\s+(sense|ok|ng)\s*$/);
      if (top) {
        table = top[1];
        item = null;
        return;
      }
      const found = line.match(field);
      if (!found || !table) return;
      if (found[1] === "概念") {
        item = { table };
        out.set(found[2].trim(), item);
      }
      if (item) item[found[1]] = found[2].trim();
    });
    return out;
  }

  function loadCardHintIndex() {
    const read = (url, type) => fetch(url, { cache: "no-store" })
      .then((res) => {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return type === "json" ? res.json() : res.text();
      })
      .catch((error) => {
        console.warn(url + " を読めませんでした", error);
        return null;
      });
    Promise.all([
      read("simple-rules/content.md", "text"),
      read("assets/card-hints.json", "json"),
      read("technique/word-signals.json", "json"),
      read("assets/card-hitokoto.json", "json"),
      read("simple-rules/exam-links.json", "json"),
      read("assets/card-a-role.json", "json"),
      read("assets/related-spots.json", "json")
    ]).then(([rules, hints, signals, hitokoto, examLinks, aRole, relatedSpots]) => {
      if (examLinks && typeof examLinks === "object") {
        pastExamLinks = examLinks;
        const panel = $("panel-study");
        linkifyPastExams(panel);
        // ⑥・⑦など richTextNodes を通らない欄にも、描き直すたびに付ける
        if (panel && window.MutationObserver) {
          let queued = false;
          new MutationObserver(() => {
            if (queued) return;
            queued = true;
            requestAnimationFrame(() => { queued = false; linkifyPastExams(panel); });
          }).observe(panel, { childList: true, subtree: true });
        }
      }
      const next = { rules: new Map(), cards: {}, kinds: {}, words: [], hitokoto: (hitokoto && hitokoto.cards) || {}, aRole: (aRole && aRole.cards) || {}, relatedSpots: (relatedSpots && relatedSpots.spots) || {} };
      if (rules) next.rules = parseSimpleRules(rules);
      if (hints) {
        next.cards = hints.cards || {};
        next.kinds = hints.kinds || {};
      }
      if (signals) {
        (signals.rules || []).filter((rule) => rule.stable && rule.pattern).forEach((rule) => {
          next.words.push(Object.assign({}, rule, {
            regex: new RegExp(rule.pattern),
            excludeRegex: rule.exclude ? new RegExp(rule.exclude) : null
          }));
        });
      }
      cardHints = next;
      if (state.studyCurrent) {
        renderStudyHints(state.studyCurrent);
        renderStudyRelated(state.studyCurrent);
      }
    });
  }

  // 科目の語を先に見る。全科目の語と同じ文字に当たったら、科目の語だけを残す。
  function matchStudyWords(item) {
    const text = String((item.variants && item.variants.a) || "").replace(/\*\*|__|==|!!|%%|@@/g, "");
    const subject = HINT_SUBJECT_NAMES[item.subjectId];
    const seen = new Set();
    const rank = (rule) => (rule.subject === "全科目" ? 1 : 0);
    const off = (cardHints.cards[studyCardId(item)] || {}).wordsOff || [];
    return cardHints.words
      .filter((rule) => rule.subject === "全科目" || rule.subject === subject)
      .filter((rule) => !off.includes(rule.id))
      .sort((a, b) => rank(a) - rank(b))
      .map((rule) => {
        if (rule.excludeRegex && rule.excludeRegex.test(text)) return null;
        const found = text.match(rule.regex);
        return found ? { rule, word: found[0] } : null;
      })
      .filter((entry) => {
        if (!entry || seen.has(entry.word)) return false;
        seen.add(entry.word);
        return true;
      })
      .slice(0, HINT_WORD_LIMIT);
  }

  // 正規表現は語幹で当てているので（「に限られ」）、画面の語は見出しの言い方（「に限られる」）で出す。
  function studyWordLabel(rule, word) {
    const named = (rule.label.match(/「[^」]+」/g) || []).find((part) => part.includes(word));
    if (named) return named;
    return word.length <= 12 ? "「" + word + "」" : rule.label;
  }

  // Aの文のうち、誤りの肢として壊された箇所に印を付ける。色の記法で文字列が要素に分かれていても囲めるよう、範囲で切り出す。
  function markStudyBrokenSpot(item, spot) {
    const node = $("study-variant-a");
    setRichText(node, (item.variants && item.variants.a) || "");
    if (!spot) return;
    const start = node.textContent.indexOf(spot);
    if (start < 0) return;
    const end = start + spot.length;
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let offset = 0;
    while (walker.nextNode()) {
      const text = walker.currentNode;
      const next = offset + text.length;
      if (offset <= start && start < next) range.setStart(text, start - offset);
      if (offset < end && end <= next) {
        range.setEnd(text, end - offset);
        break;
      }
      offset = next;
    }
    const mark = make("span", { className: "study-broken-spot" });
    mark.append(range.extractContents());
    range.insertNode(mark);
  }

  function studyHintRow(kind, href, tagText, title, apply, note) {
    const row = make("li", { className: "study-hint study-hint-" + kind });
    row.append(make("a", { className: "study-hint-tag", href, target: "_blank", rel: "noopener" }, tagText));
    const body = make("div", { className: "study-hint-body" });
    const head = make("p", { className: "study-hint-title" });
    setRichText(head, title);
    body.append(head);
    if (apply) {
      const line = make("p", { className: "study-hint-apply" });
      line.append(make("b", {}, "この問題では"), " ");
      const text = make("span", {});
      setRichText(text, apply);
      line.append(text);
      body.append(line);
    }
    if (note) {
      const line = make("p", { className: "study-hint-note" });
      setRichText(line, note);
      body.append(line);
    }
    row.append(body);
    return row;
  }

  function renderStudyHints(item) {
    const box = $("study-hints");
    const list = $("study-hints-list");
    list.replaceChildren();
    // 高速○×は時間を測るので出さない。
    // 「解く前に答えを表示」を切っているときは、回答するまで出さない。この欄も問題文の印も答えが分かるため。
    const visible = Boolean(item) && !isRapidStudyView()
      && (state.studyAnswered || $("study-show-answer").checked);
    const hint = visible ? cardHints.cards[studyCardId(item)] || {} : {};
    if (item) markStudyBrokenSpot(item, hint.break && hint.break.spot);
    // Aが判例の一般論（物差し）か、事件への当てはめ（結論）か（assets/card-a-role.json、2026-11-09に利用者が依頼）。
    // ○×は割れないので、解く前から出す。⑤の印と同じ名前にそろえる
    const roleBox = $("study-a-role");
    const aRole = item ? (cardHints.aRole || {})[studyCardId(item)] : "";
    roleBox.hidden = !aRole;
    roleBox.className = "study-a-role" + (aRole ? " role-" + aRole : "");
    roleBox.textContent = aRole === "rule" ? "物差し（一般論）" : aRole === "application" ? "当てはめ（この事件の結論）" : "";
    roleBox.title = aRole === "rule" ? "判例が示した、ほかの事件にも使う一般論" : aRole === "application" ? "判例の物差しを、その事件や事例に当てはめた結論" : "";
    // ひとこと（assets/card-hitokoto.json、2026-11-06に利用者が依頼）：問題文のすぐ下に、ニュースや身近な場面で
    // ピンとくる柔らかい一言を出す。答えが分かる文なので、この欄と同じく回答後か「解く前に答えを表示」のときだけ出す。
    const hitokotoBox = $("study-hitokoto");
    const hitokoto = visible ? cardHints.hitokoto[studyCardId(item)] : "";
    hitokotoBox.hidden = !hitokoto;
    if (hitokoto) hitokotoBox.replaceChildren(make("span", { className: "study-hitokoto-label" }, "ひとこと"), ...richTextNodes(hitokoto));
    else hitokotoBox.replaceChildren();
    if (!visible) {
      box.hidden = true;
      return;
    }
    let hasNg = false;
    (hint.rules || []).forEach((entry) => {
      const rule = cardHints.rules.get(entry.name);
      if (!rule) return;
      const info = HINT_RULE_TABLES[rule.table];
      if (rule.table === "ng") hasNg = true;
      list.append(studyHintRow(
        "rule",
        "simple-rules/#" + rule.table,
        "常識：" + info.text,
        rule["概念"],
        entry.apply,
        rule[info.field]
      ));
    });
    const kind = hint.break && cardHints.kinds[hint.break.kind];
    if (kind) {
      list.append(studyHintRow(
        "break",
        "technique/#how",
        "テクニック：誤りの作り方",
        "「" + kind.label + "」で作られた×の肢",
        hint.break.where,
        (hint.break.spot ? "問題文の赤い部分です。" : "") + "見る場所：" + kind.look
      ));
    }
    // 数字を使った問題には、数字の覚え方（numbers/）のどこを見ればよいかを、この問題での読み方と一緒に出す（2026-11-03に利用者が依頼）。
    const numbers = hint.numbers;
    if (numbers && numbers.to) {
      list.append(studyHintRow(
        "number",
        "numbers/#" + numbers.to,
        "数字の覚え方",
        numbers.label,
        numbers.apply,
        HINT_NUMBER_SORTS[numbers.sort] || ""
      ));
    }
    matchStudyWords(item).forEach(({ rule, word }) => {
      const sideText = rule.direction === "true" ? "正しい" : "誤り";
      const fits = (rule.direction === "true") === Boolean(item.correct);
      list.append(studyHintRow(
        "word",
        "technique/#word",
        "テクニック：語",
        studyWordLabel(rule, word) + "があると" + sideText + "寄り",
        fits ? "この文も傾向どおりです。" : "この文は傾向と逆です。語は決め手にせず、中身で判定します。",
        rule.subject + "の過去問で" + rule.count + "肢中" + rule.hit + "%が" + sideText + "（同じ問題の平均は" + rule.base + "%）。"
      ));
    });
    // 「言い切るとだめ」を「このカードの答えは逆」と読まないようにする（2026-11-01に利用者が実際にそう読んだ）。
    $("study-hints-ng-note").hidden = !hasNg;
    box.hidden = !list.children.length;
  }

  // AGENTS.md §5.1：処分性・原告適格・狭義の訴えの利益は、理解せず判例の○×を暗記で通す範囲。
  // このカードが出たら、解説を読み込まずに済むよう暗記クイズ（tools/）への入口を上部に出す（2026-11-05、利用者の依頼）。
  // カード正本とbundleには書かない（編集者向けの方針をカードの本文へ入れない、§5.1）。
  const MEMORIZE_ONLY_CARD_IDS = new Set([
    "gyo-litigation-nursery-ordinance-001",
    "gyo-litigation-water-rate-ordinance-001",
    "gyo-litigation-land-readjustment-plan-001",
    "gyo-litigation-zoning-001",
    "gyo-litigation-road-designation-001",
    "gyo-litigation-medical-recommendation-001",
    "gyo-litigation-refund-notice-refusal-001",
    "gyo-litigation-standing-001",
    "gyo-litigation-interest-after-effect-001",
    "gyo-litigation-document-evidence-interest-001"
  ]);

  // 結論だけを二択で反復する暗記クイズのセット（static/tools/data/*.json）と、関係するカード（2026-11-05）。
  // 回答前に出しても答えは割れない（セットの名前だけを出す）。カード正本とbundleには書かない。
  const QUIZ_SETS = {
    "kenpo-ratio": "憲法の割合・人数",
    numbers: "数字の二択",
    gakujo: "講学上の分類",
    tetsuzuki: "行政手続法：義務か努力義務か・聴聞か弁明か",
    kokubai: "国家賠償法：あたるか・誰が払うか",
    iken: "憲法の判例：違憲か合憲か"
  };
  const QUIZ_SET_BY_CARD = {
    "con-diet-autonomy-discipline-001": "kenpo-ratio",
    "gyo-aia-review-period-001": "numbers",
    "gyo-litigation-filing-period-001": "numbers",
    "gyo-litigation-filing-period-after-review-001": "numbers",
    "gyo-litigation-no-filing-period-001": "numbers",
    "min-general-capacity-demand-001": "numbers",
    "min-general-prescription-life-body-five-years-001": "numbers",
    "min-property-stolen-goods-recovery-001": "numbers",
    "min-general-disappearance-declaration-001": "numbers",
    "gk-koseki-birth-notification-001": "numbers",
    "gyo-act-incidental-terms-001": "gakujo",
    "gyo-act-withdrawal-001": "gakujo",
    "gyo-aps-review-criteria-001": "tetsuzuki",
    "gyo-aps-disposition-standard-001": "tetsuzuki",
    "gyo-aps-standard-period-001": "tetsuzuki",
    "gyo-aps-third-party-hearing-001": "tetsuzuki",
    "gyo-aps-hearing-classification-001": "tetsuzuki",
    "gyo-aps-hearing-001": "tetsuzuki",
    "gyo-aps-hearing-002": "tetsuzuki",
    "gyo-aps-hearing-exception-001": "tetsuzuki",
    "gyo-aps-hearing-no-review-001": "tetsuzuki",
    "gyo-aps-hearing-notice-001": "tetsuzuki",
    "gyo-aps-adverse-definition-001": "tetsuzuki",
    "gyo-aps-correction-request-001": "tetsuzuki",
    "gyo-aps-hearing-file-access-001": "tetsuzuki",
    "gyo-aps-hearing-report-001": "tetsuzuki",
    "gyo-state-comp-public-official-liability-001": "kokubai",
    "gyo-state-comp-unidentified-official-001": "kokubai",
    "gyo-state-comp-judge-ruling-001": "kokubai",
    "gyo-state-comp-foreigner-reciprocity-001": "kokubai",
    "gyo-state-comp-delayed-response-001": "kokubai",
    "gyo-state-comp-public-facility-001": "kokubai",
    "gyo-state-comp-facility-budget-001": "kokubai",
    "gyo-state-comp-facility-use-related-001": "kokubai",
    "gyo-state-comp-cost-bearer-001": "kokubai",
    "gyo-state-comp-fire-liability-001": "kokubai",
    "gyo-state-comp-facility-avoidability-001": "kokubai",
    "gyo-state-comp-facility-scope-001": "kokubai",
    "gyo-state-comp-tax-correction-duty-001": "kokubai",
    "gyo-state-comp-police-chase-001": "kokubai",
    "gyo-state-comp-public-power-scope-001": "kokubai",
    "gyo-state-comp-legislative-act-001": "kokubai",
    "gyo-state-comp-objective-appearance-001": "kokubai",
    "gyo-state-comp-designated-inspection-001": "kokubai",
    "gyo-state-comp-private-delegation-001": "kokubai",
    "con-eq-family-name-001": "iken",
    "con-due-process-standing-001": "iken",
    "con-civil-servant-political-act-001": "iken"
  };

  function renderMemorizeOnlyLink(item) {
    const setName = QUIZ_SET_BY_CARD[studyCardId(item)];
    if (setName) {
      return make("a", {
        className: "badge memorize-only",
        href: "tools/" + setName + ".html",
        title: "結論だけを二択で反復する暗記クイズ。記録はこの端末だけに残り、カードの回答履歴には入りません。"
      }, "暗記クイズ：" + QUIZ_SETS[setName] + " →");
    }
    if (!MEMORIZE_ONLY_CARD_IDS.has(studyCardId(item))) return null;
    return make("a", {
      className: "badge memorize-only",
      href: "tools/",
      title: "処分性・原告適格・訴えの利益は、理由を理解せず判例の○×だけを覚える範囲です。解説は結論の行だけ読み、数は暗記クイズでこなします。"
    }, "暗記で通す範囲：解説は結論だけ・判例○×クイズへ →");
  }

  function renderStudyPriority(item) {
    const entry = cardPriority.get(studyCardId(item));
    if (!entry) return null;
    const info = PRIORITY_LABELS[entry.prio];
    return make("a", {
      className: "badge prio " + info.className,
      href: entry.map.dir + "/",
      title: entry.map.label + "マップでの優先度：" + entry.prio + "（" + info.help + "）。押すとマップを開きます。"
    }, info.text);
  }

  let minpoDrillByCard = new Map();
  function loadMinpoDrillIndex() {
    Promise.all(DRILLS.map((drill) =>
      fetch(drill.dir + "/chapters.json", { cache: "no-cache", headers: { Accept: "application/json" } })
        .then((res) => {
          if (!res.ok) throw new Error("HTTP " + res.status);
          return res.json();
        })
        .then((data) => ({ drill, data }))
        .catch((error) => {
          console.warn(drill.drillName + "の章一覧を読めませんでした", error);
          return null;
        })
    )).then((loaded) => {
      const map = new Map();
      loaded.filter(Boolean).forEach(({ drill, data }) => {
        (Array.isArray(data.chapters) ? data.chapters : []).forEach((chapter) => {
          const label = String(chapter.title || chapter.id).split("――")[0];
          (Array.isArray(chapter.questions) ? chapter.questions : []).forEach((question) => {
            if (!question || !question.cardId) return;
            const list = map.get(question.cardId) || [];
            if (!list.some((entry) => entry.dir === drill.dir && entry.id === chapter.id)) {
              list.push({ dir: drill.dir, drillName: drill.drillName, id: chapter.id, label });
            }
            map.set(question.cardId, list);
          });
        });
      });
      minpoDrillByCard = map;
      // 先に描いたカードへも反映する
      if (state.studyCurrent) renderSourceLinks($("study-source-links"), state.studyCurrent);
      const card = state.cards && state.cards[state.cardIndex];
      if (card) renderSourceLinks($("editorial-source-links"), card);
    });
  }

  function renderStudyMarkControls(item) {
    const progress = getCardProgress(studyCardId(item));
    const certainButton = $("study-certain-button");
    certainButton.textContent = progress.certain ? "「絶対覚えた」を解除する" : "絶対覚えた（おまかせから外す）";
    certainButton.classList.toggle("is-certain", progress.certain);
    $("study-reset-button").hidden = !progress.mastered && !progress.resetCount;
    const history = [];
    if (progress.graduatedTimes) history.push("これまでに卒業 " + progress.graduatedTimes + "回");
    if (progress.resetCount) history.push("リセット " + progress.resetCount + "回");
    if (progress.certain) history.push("絶対覚えた");
    $("study-certain-status").textContent = history.join(" · ");
    $("study-certain-status").className = "study-mark-status";
    $("study-confidence-status").textContent = progress.lastConfidence
      ? "前回の手ごたえ: " + confidenceLabel(progress.lastConfidence)
      : "";
    $("study-confidence-status").className = "study-mark-status";
    document.querySelectorAll("[data-study-confidence]").forEach((button) => {
      button.classList.remove("active");
    });
  }

  function confidenceLabel(value) {
    return { sure: "確信あり", likely: "たぶん", guess: "あてずっぽう" }[value] || value;
  }

  function renderStudyGraduatedList() {
    const section = $("study-graduated");
    const graduatedScope = $("study-scope").value === "graduated";
    section.hidden = !graduatedScope || isWeaknessStudyView();
    if (section.hidden) return;
    const cards = getStudyTopicCards().filter(isStudyGraduated);
    $("study-graduated-count").textContent = cards.length + "件";
    const nodes = cards.map((item) => {
      const cardId = studyCardId(item);
      const progress = getCardProgress(cardId);
      const row = make("article", { className: "graduated-item" });
      const head = make("div", { className: "graduated-head" });
      head.appendChild(make("strong", {}, item.subtopic || cardId));
      if (progress.certain) head.appendChild(make("span", { className: "graduated-badge certain" }, "絶対覚えた"));
      if (progress.mastered) head.appendChild(make("span", { className: "graduated-badge" }, "習得済み"));
      row.appendChild(head);
      row.appendChild(make("small", {}, [
        cardId,
        "正解 " + progress.correct + " / 不正解 " + progress.incorrect,
        progress.graduatedTimes ? "卒業 " + progress.graduatedTimes + "回" : null
      ].filter(Boolean).join(" · ")));
      const actions = make("div", { className: "graduated-actions" });
      if (progress.certain) {
        actions.appendChild(make("button", {
          type: "button", className: "secondary-button",
          dataset: { graduatedAction: "release", cardId }
        }, "「絶対覚えた」を解除"));
      }
      if (progress.mastered) {
        actions.appendChild(make("button", {
          type: "button", className: "secondary-button",
          dataset: { graduatedAction: "reset", cardId }
        }, "習得をリセット"));
      }
      row.appendChild(actions);
      return row;
    });
    $("study-graduated-list").replaceChildren(...(nodes.length
      ? nodes
      : [make("p", {}, "この条件に卒業済みの問題はありません。")]));
  }

  // 「平成18年度〜令和7年度」のような集計範囲から、表示用の年数を作る
  function frequencySpanLabel(scope) {
    const years = String(scope || "").match(/(平成|令和)\s*(\d+|元)\s*年度/g);
    if (!years || years.length < 2) return "過去問";
    const toYear = (text) => {
      const era = text.startsWith("令和") ? 2018 : 1988;
      const digits = text.replace(/[^0-9元]/g, "");
      return era + (digits === "元" ? 1 : Number(digits));
    };
    const span = toYear(years[years.length - 1]) - toYear(years[0]) + 1;
    return span > 0 ? span + "年" : "過去問";
  }

  function renderStudyFrequency(item) {
    const node = $("study-frequency");
    const frequency = item.frequency;
    node.hidden = !frequency;
    if (!frequency) {
      node.textContent = "";
      node.removeAttribute("title");
      return;
    }
    // 集計した年の幅はカードごとに違う。行政法・民法は20年、後から足した科目は10年なので、
    // 「20年の出題傾向」と決め打ちにせず frequency.scope から年数を出す。
    const span = frequencySpanLabel(frequency.scope);
    node.textContent = span + "の出題傾向：" + frequency.label + " · 関連出題 " + frequency.occurrences + "問（" + frequency.yearCount + "年度）";
    node.title = frequency.scope + "。" + frequency.basis + "。単に同じ分野というだけの問題は回数に含めていません。";
  }

  function renderStudyBadges(item) {
    const relatedCount = (item.relatedPastQuestions || []).length;
    const labels = [item.category, item.topic];
    const weaknessTarget = state.weaknessTargets.get(studyCardId(item));
    if (weaknessTarget) {
      labels.push({
        weak: "苦手",
        watch: "要観察",
      }[weaknessTarget.status]);
    }
    if (relatedCount) labels.push(relatedCount + "件の実際の肢");
    if (item.derivedFromWritten) labels.push("記述式から作成");
    if (isStudyCertain(item)) labels.push("絶対覚えた");
    if (isStudyMastered(item)) labels.push("習得済み");
    renderBadges($("study-badges"), labels);
    const priority = renderStudyPriority(item);
    if (priority) $("study-badges").prepend(priority);
    const memorizeOnly = renderMemorizeOnlyLink(item);
    if (memorizeOnly) $("study-badges").append(memorizeOnly);
    const kind = state.studyCurrentKind;
    if (kind && kind.cardId === studyCardId(item)) {
      $("study-badges").prepend(make("span", { className: "badge card-kind " + kind.className }, kind.label));
    }
  }

  // はじめてのカードか復習かを、カードの先頭に出す。「今日の学習」ではサーバーが決めた
  // 区分（リセット後は「はじめて」に戻る）を、それ以外は回答履歴の有無を使う。
  // 出題した時点で決めて持っておく。答えた直後に「復習」へ変わると紛らわしい。
  function studyCardKind(item) {
    const cardId = studyCardId(item);
    let isNew;
    if ($("study-scope").value === "today" && state.todayQueueStates && state.todayQueueStates.has(cardId)) {
      isNew = state.todayQueueStates.get(cardId) === "new";
    } else {
      const progress = getCardProgress(cardId);
      isNew = progress.correct + progress.incorrect === 0;
    }
    return isNew
      ? { cardId, label: "はじめて", className: "kind-new" }
      : { cardId, label: "復習", className: "kind-review" };
  }

  function renderStudyHistory(item) {
    const progress = getCardProgress(studyCardId(item));
    $("study-history-label").textContent = "正解 " + progress.correct + " / 不正解 " + progress.incorrect;
    $("study-card-correct-count").textContent = progress.correct;
    $("study-card-incorrect-count").textContent = progress.incorrect;
    const median = $("study-card-median");
    median.textContent = secondsLabel(progress.medianResponseMs);
    median.className = progress.medianResponseMs !== null && progress.medianResponseMs > RAPID_TARGET_SECONDS * 1000 ? "slow" : "";
    median.parentElement.title = progress.responseSamples
      ? "この問題に答えるまでの時間の中央値（" + progress.responseSamples + "回分）"
      : "解答時間はまだ記録されていません";
  }

  // カードの中身を確かめたいだけのときに、回答せず解説だけを開く。
  // **回答として記録しない。** card_attempts へ入れると正答率と間隔反復の期日が動き、
  // 「読んだだけ」が「正解した」ことになってしまう。
  function revealStudyCard() {
    // 高速○×は時間を測って解く画面で、セットの正答率をまとめて出す。
    // 覗く操作はその意味を壊すうえ、次へ進む位置を回答数で数えているので出さない。
    if (isRapidStudyView() || state.studyAnswered || !state.studyCurrent) return;
    const item = state.studyCurrent;
    state.studyAnswered = true;
    state.studyRevealedOnly = true;
    state.studyLastSelected = null;
    state.studyLastAttemptId = null;
    stopStudyTimer();
    document.querySelectorAll("[data-study-answer]").forEach((choice) => {
      choice.disabled = true;
      if ((choice.dataset.studyAnswer === "true") === Boolean(item.correct)) {
        choice.classList.add("correct-answer");
      }
    });
    renderStudyAnswer(item, null, null);
  }

  function answerStudyCard(button) {
    if (state.studyAnswered || !state.studyCurrent) return;
    const item = state.studyCurrent;
    const selected = button.dataset.studyAnswer === "true";
    const isCorrect = selected === Boolean(item.correct);
    const answeredAt = new Date().toISOString();
    const attemptId = "card-attempt-" + uuid();
    // 高速○×はFSRSの期日を動かさないので、あとで見分けられるよう mode に残す。
    // これまでは scope の値（review など）が入っていて区別できなかった。
    const studyMode = isRapidStudyView()
      ? "rapid"
      : isWeaknessStudyView() ? "weakness" : isPickedStudyView() ? "picked" : $("study-scope").value;
    const responseMs = state.studyStartedAt === null
      ? null
      : Math.max(0, Math.min(86400000, Math.round(performance.now() - state.studyStartedAt)));
    const attempt = {
      eventId: attemptId,
      attemptId,
      sessionId: state.sessionId,
      studyDeckId: state.activeStudyDeck && state.activeStudyDeck.id || undefined,
      cardId: studyCardId(item),
      answerRevision: studyAnswerRevision(item),
      selectedAnswer: selected,
      mode: studyMode,
      orderMode: $("study-order").value,
      topicFilter: $("study-topic").value,
      scopeMode: studyMode,
      shownAt: state.studyShownAt,
      answeredAt,
      responseMs,
      questionPosition: state.studyFiltered.indexOf(item) + 1,
      appVersion: APP_VERSION
    };

    state.studyAnswered = true;
    state.studyLastSelected = selected;
    state.studyLastCorrect = isCorrect;
    state.studyLastAttemptId = attemptId;
    stopStudyTimer();
    flashStudyResult(isCorrect);
    if (isRapidStudyView()) {
      state.rapidLog.push({
        cardId: studyCardId(item),
        subtopic: item.subtopic || "",
        correct: isCorrect,
        ms: responseMs
      });
    }
    queueCardAttempt(attempt);
    rebuildCardProgress();
    renderStudyProgressDisplays();
    scheduleCardPendingSync();
    document.querySelectorAll("[data-study-answer]").forEach((choice) => {
      choice.disabled = true;
      if ((choice.dataset.studyAnswer === "true") === Boolean(item.correct)) choice.classList.add("correct-answer");
    });
    if (!isCorrect) button.classList.add("selected-wrong");
    renderStudyAnswer(item, selected, isCorrect);
  }

  function renderStudyAnswer(item, selected, isCorrect) {
    // selected が null のときは「答えを見る」で開いた場合。回答していないので、
    // 正解・不正解の判定文も、選んだ答えも出さない。正答率にも入らない。
    const revealedOnly = selected === null;
    renderStudyHints(item);
    $("study-feedback").textContent = revealedOnly
      ? "答えを見ました（この回は記録していません）"
      : isCorrect ? "正解です！" : "今回は不正解です";
    $("study-selected-answer").textContent = revealedOnly ? "—（回答なし）" : studyTruthLabel(selected);
    $("study-correct-answer").textContent = studyTruthLabel(Boolean(item.correct));
    setRichText($("study-correction-text"), item.correction || "");
    renderStudyFigures(item);
    setRichText($("study-memory-point"), item.memoryPoint || item.variants && item.variants.c || "");
    const explanations = item.explanations || {};
    const deep = explanations.deepDive || {};
    setRichText($("study-normal-explanation"), explanations.normal || "");
    setRichText($("study-deep-background"), deep.background || "");
    setRichText($("study-deep-trap"), deep.trap || "");
    setRichText($("study-deep-example"), deep.example || "");
    setRichText($("study-common-sense"), explanations.commonSense || "");
    $("study-answer-summary").classList.toggle("incorrect-result", !revealedOnly && !isCorrect);
    $("study-answer-summary").classList.toggle("revealed-only", revealedOnly);
    // 誤答は自動で Again。選ばせると「間違えたのに Hard」ができてしまう。
    // 「答えを見る」だけの回も、回答していないので評価を出さない。
    const askRating = !revealedOnly && isCorrect === true;
    $("study-rating-group").classList.toggle("for-wrong-answer", !askRating);
    $("study-rating-question").textContent = askRating
      ? "どのくらい思い出せましたか？"
      : revealedOnly
        ? "この回は記録していません"
        : "思い出せなかった扱い（Again）で記録しました";
    $("study-confidence-status").textContent = askRating
      ? "キーボードの 1〜4 でも選べます。選ばなければ「普通にわかった」として扱います。"
      : "";
    document.querySelectorAll("[data-study-confidence]").forEach((node) => {
      node.setAttribute("aria-pressed", "false");
    });
    if (askRating) renderStudyRatingIntervals(item);
    renderStudyAccuracy();
    renderStudyBasis(item);
    renderStudyRelated(item);
    renderStudyCrossField(item);
    renderStudyComparisonTable(item);
    renderStudyLearnerQa(item);
    renderStudyAnswerPreview();
    $("study-answer-panel").hidden = false;
    requestAnimationFrame(() => $("study-answer-summary").focus({ preventScroll: true }));
  }

  // 解説図は回答後にだけ出す。A・B・Cの並ぶ出題面へ図を出すと、読む前に答えが割れる。
  // 出す位置は「正しい形で覚えると」の直後で固定する。2026-07-31まで置き場所を選べたが、
  // 深掘りは3列の格子なので、そこへ図を入れると1枠だけ横に伸びて右側が空いた。
  // srcはbundle側でも同じ形に限っているが、画面側でも確かめてから <img> に載せる。
  const CARD_FIGURE_SRC = /^assets\/card-figures\/[A-Za-z0-9][A-Za-z0-9._-]*\.(?:png|svg|webp)$/;
  const PAST_EXAM_URL = /^https:\/\/www\.pro\.goukakudojyo\.com\/worksheet2\/w_main(?:nendo|arch)\.php\?queID=\d+$/;

  // 図をクリックすると、その場で画面いっぱいに拡大する（2026-11-09に利用者が依頼）。
  // 閉じるのは、もう一度クリック・Esc・閉じるボタン。新しいタブで開く既存のリンクは残す（Ctrl/⌘クリック）。
  function openFigureZoom(src, alt) {
    let dialog = $("figure-zoom");
    if (!dialog) {
      dialog = make("dialog", { id: "figure-zoom", className: "figure-zoom" });
      const close = make("button", { type: "button", className: "figure-zoom-close" }, "閉じる ×");
      const img = make("img", { alt: "" });
      dialog.append(close, img);
      dialog.addEventListener("click", () => dialog.close());
      document.body.appendChild(dialog);
    }
    const img = dialog.querySelector("img");
    img.src = src;
    img.alt = alt || "";
    dialog.showModal();
  }
  document.addEventListener("click", (event) => {
    const link = event.target.closest && event.target.closest(".study-figure a");
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    const img = link.querySelector("img");
    if (!img) return;
    event.preventDefault();
    openFigureZoom(img.getAttribute("src"), img.getAttribute("alt"));
  });

  function renderStudyFigures(item) {
    const nodes = (Array.isArray(item.figures) ? item.figures : [])
      .filter((figure) => figure && CARD_FIGURE_SRC.test(String(figure.src || "")))
      .map((figure) => {
        const element = make("figure", { className: "study-figure" });
        const link = make("a", { href: figure.src, target: "_blank", rel: "noopener noreferrer" });
        link.appendChild(make("img", {
          src: figure.src,
          alt: figure.alt || "",
          loading: "lazy",
          decoding: "async"
        }));
        element.appendChild(link);
        if (figure.caption) element.appendChild(make("figcaption", {}, figure.caption));
        return element;
      });
    const container = $("study-figures");
    container.replaceChildren(...nodes);
    container.hidden = !nodes.length;
  }

  function renderStudyBasis(item) {
    const legalAsOf = item.lawAsOf || state.activeStudyDeck && state.activeStudyDeck.lawAsOf || state.overview.bundle && state.overview.bundle.legalAsOf || "2026-04-01";
    $("study-law-date").textContent = "令和8年度試験の法令基準日：" + legalAsOf;
    const nodes = (item.legalBasis || []).map((basis) => {
      const li = make("li");
      const link = make("a", { target: "_blank", rel: "noopener noreferrer" }, basis.label || "根拠資料");
      setSafeHref(link, basis.url);
      if (link.hidden) return make("li", {}, basis.label || "根拠資料");
      li.appendChild(link);
      return li;
    });
    $("study-basis-list").replaceChildren(...(nodes.length ? nodes : [make("li", {}, "根拠資料を編集中です。")]));
  }

  function renderStudyRelated(item) {
    const refs = item.relatedPastQuestions || [];
    const origin = item.derivedFromWritten;
    // ⑤に載せられる通常択一肢がないカード（組合せ・記述式由来のみ）は見出しごと隠す
    $("study-related-section").hidden = !origin && !refs.length;
    $("study-related-count").textContent = origin
      ? "記述式由来 1問" + (refs.length ? "＋関連肢 " + refs.length + "件" : "")
      : refs.length + "件";
    const nodes = [];
    if (origin) {
      const article = make("article", { className: "study-related-item" });
      article.appendChild(make("p", {}, origin.promptSummary || "記述式で問われた場面"));
      const meta = make("footer");
      meta.appendChild(make("span", {}, "記述式から○×化"));
      meta.appendChild(make("span", {}, origin.label || "記述式"));
      // 合格道場の問題ページを優先する（2026-11-03に利用者が指示）。無いときだけ公式PDF
      if (safeUrl(origin.providerUrl)) meta.appendChild(make("a", { href: origin.providerUrl, target: "_blank", rel: "noopener noreferrer" }, "出典を見る ↗"));
      else if (safeUrl(origin.officialQuestionUrl)) meta.appendChild(make("a", { href: origin.officialQuestionUrl, target: "_blank", rel: "noopener noreferrer" }, "公式問題を見る ↗"));
      article.appendChild(meta);
      nodes.push(article);
    }
    refs.forEach((ref) => {
      const evidence = state.evidenceById.get(ref.choiceId) || ref;
      const url = ref.sourceUrl || evidence.sourceUrl;
      const article = make("article", { className: "study-related-item" });
      const statement = evidence.statementText || evidence.officialOriginalText || ref.statementText || ref.text || "関連する過去問肢";
      // 語句だけの肢は、何を問われたのかが分からないので設問の文脈を添える
      const context = evidence.contextSummary || ref.contextSummary;
      if (context) article.appendChild(make("p", { className: "study-related-context" }, context));
      const body = make("p", { className: "study-related-text" });
      body.replaceChildren(...relatedStatementNodes(statement, (cardHints.relatedSpots || {})[ref.choiceId], item.evidenceHighlights));
      article.appendChild(body);
      const meta = make("footer");
      const historical = ref.historicalTruth !== undefined ? ref.historicalTruth : evidence.historicalTruth;
      if (typeof historical === "boolean") meta.appendChild(make("span", { className: historical ? "true" : "false" }, "出題時 " + (historical ? "○" : "×")));
      const era = ref.eraYear || evidence.eraYear || (evidence.examYear ? yearLabel(evidence.examYear) : "");
      const questionNumber = ref.questionNumber || evidence.questionNumber;
      const choiceNumber = ref.choiceNumber || evidence.choiceNumber;
      meta.appendChild(make("span", {}, [era, questionNumber ? "問" + questionNumber : null, choiceNumber ? "肢" + choiceNumber : null].filter(Boolean).join(" · ")));
      const formatText = evidenceFormatLabel(ref.questionFormat || evidence.questionFormat);
      if (formatText) meta.appendChild(make("span", { className: "format" }, formatText));
      // ⑤は原文のまま出すのが原則。取得元が法改正に合わせて直した肢だけは、
      // 出題当時の文言と違うことが分かるようにする
      const amended = (ref.modified !== undefined ? ref.modified : evidence.modified) === true;
      if (amended) meta.appendChild(make("span", { className: "amended" }, "法改正に合わせた改題版"));
      // 旧10年（平成18〜27年度）の肢は取得元の解説が無いので、現行法での正誤をe-Govで
      // 確かめている。読み手が裏取りの経路を区別できるように印を出す
      if ((ref.sourceEra || evidence.sourceEra) === "archive") {
        meta.appendChild(make("span", { className: "rechecked" }, "現行法で再確認済み"));
      }
      // 受験したばかりの本試験（令和8年度）の肢は、利用者の問題用紙から書き起こしたもの。
      // 合格道場に問題ページができるまでは出典リンクが無いので、リンクが無い肢だけその旨を添える
      if ((ref.sourceEra || evidence.sourceEra) === "exam_transcript") {
        meta.appendChild(make("span", { className: "rechecked" }, "本試験の書き起こし" + (safeUrl(url) ? "" : "（リンクは公開後）")));
      }
      meta.appendChild(make("span", {}, relationLabel(ref.relation)));
      // 判例の肢が「今後も使う一般論」か「この事件の結論」か（2026-11-09に利用者が依頼）。
      // 一緒に正誤が決まる当てはめの肢を見分け、肢の向きをそろえて読むための印
      if (ref.role === "rule") meta.appendChild(make("span", { className: "role-rule", title: "判例が示した、ほかの事件にも使う一般論" }, "物差し（一般論）"));
      if (ref.role === "application") meta.appendChild(make("span", { className: "role-application", title: "その事件に物差しを当てはめた結論" }, "当てはめ（この事件の結論）"));
      if (safeUrl(url)) meta.appendChild(make("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, "出典を見る ↗"));
      article.appendChild(meta);
      // カードを作った側の「ひとこと」（この肢がカードとどう関係するか）。回答後の⑤にだけ出る
      if (ref.note) article.appendChild(make("p", { className: "study-related-note" }, "ひとこと：" + ref.note));
      nodes.push(article);
    });
    $("study-related-list").replaceChildren(...(nodes.length ? nodes : [make("p", {}, "関連する実際の肢を編集中です。")]));
  }

  function renderStudyCrossField(item) {
    const comparisons = Array.isArray(item.crossFieldComparisons) ? item.crossFieldComparisons : [];
    const section = $("study-cross-field");
    section.hidden = !comparisons.length;
    $("study-cross-field-count").textContent = comparisons.length ? comparisons.length + "件" : "";
    const nodes = comparisons.map((comparison) => {
      const article = make("article", { className: "cross-field-item" });
      const heading = make("div", { className: "cross-field-heading" });
      heading.appendChild(make("strong", {}, comparison.title));
      heading.appendChild(make("span", {}, [comparison.comparedCategory, comparison.comparedTopic].filter(Boolean).join(" · ")));
      article.appendChild(heading);
      article.appendChild(make("p", {}, comparison.explanation));
      if (comparison.memoryCue) article.appendChild(make("small", {}, "見分け方：" + comparison.memoryCue));
      if (comparison.relatedCardId && state.studyById.has(comparison.relatedCardId)) {
        // 新しいタブで開く（2026-11-03に利用者が依頼）。解いている途中のカードを離れずに見比べられる。
        // 開いた先は既存のdeep link（?cardId=）で、読込済みIDとの完全一致だけを通す。
        const link = make("a", {
          className: "cross-field-jump",
          href: "?cardId=" + encodeURIComponent(comparison.relatedCardId) + "#study",
          target: "_blank",
          rel: "noopener",
        }, "関連論点を開く ↗");
        article.appendChild(link);
      }
      return article;
    });
    $("study-cross-field-list").replaceChildren(...nodes);
  }

  function renderStudyComparisonTable(item) {
    const table = item.comparisonTable;
    const rows = table && Array.isArray(table.rows) ? table.rows : [];
    const section = $("study-comparison-table");
    section.hidden = rows.length < 2;
    if (section.hidden) {
      $("study-comparison-rows").replaceChildren();
      return;
    }
    $("study-comparison-title").textContent = table.title || "";
    const nodes = rows.map((row) => {
      const article = make("article", { className: "comparison-row" });
      const heading = make("div", { className: "comparison-row-heading" });
      heading.appendChild(make("strong", {}, row.label));
      if (row.article) heading.appendChild(make("span", {}, row.article));
      article.appendChild(heading);
      article.appendChild(make("p", {}, row.rule));
      article.appendChild(make("b", {}, row.conclusion));
      return article;
    });
    $("study-comparison-rows").replaceChildren(...nodes);
    $("study-comparison-cue").textContent = table.memoryCue || "";
  }

  // ⑨ 質問ノート。利用者がこのカードについて聞いたことと、その回答。
  // 回答後にだけ出す。答えそのものを書いているので、出題面へ出すと○×が割れる。
  // 図は⑧と同じ置き場所・同じ形だけを通す。
  function renderStudyLearnerQa(item) {
    const entries = (Array.isArray(item.learnerQa) ? item.learnerQa : [])
      .filter((entry) => entry && entry.question && entry.answer);
    const section = $("study-learner-qa");
    section.hidden = !entries.length;
    $("study-learner-qa-count").textContent = entries.length ? entries.length + "件" : "";
    const nodes = entries.map((entry) => {
      const article = make("article", { className: "learner-qa-item" });
      const question = make("div", { className: "learner-qa-question" });
      question.appendChild(make("b", {}, "Q"));
      question.appendChild(make("p", {}, entry.question));
      if (entry.askedAt) question.appendChild(make("small", {}, entry.askedAt + " に質問"));
      article.appendChild(question);
      const answer = make("div", { className: "learner-qa-answer" });
      answer.appendChild(make("b", {}, "A"));
      const body = make("p");
      setRichText(body, entry.answer);
      answer.appendChild(body);
      article.appendChild(answer);
      const pastExams = (Array.isArray(entry.pastExams) ? entry.pastExams : [])
        .filter((exam) => exam && exam.label && PAST_EXAM_URL.test(String(exam.url || "")));
      if (pastExams.length) {
        const links = make("p", { className: "learner-qa-exams" });
        links.appendChild(make("span", {}, "過去問を開く"));
        pastExams.forEach((exam) => {
          links.appendChild(make("a", { href: exam.url, target: "_blank", rel: "noopener noreferrer" }, exam.label));
        });
        article.appendChild(links);
      }
      const figures = (Array.isArray(entry.figures) ? entry.figures : [])
        .filter((figure) => figure && CARD_FIGURE_SRC.test(String(figure.src || "")))
        .map((figure) => {
          const element = make("figure", { className: "study-figure" });
          const link = make("a", { href: figure.src, target: "_blank", rel: "noopener noreferrer" });
          link.appendChild(make("img", { src: figure.src, alt: figure.alt || "", loading: "lazy", decoding: "async" }));
          element.appendChild(link);
          if (figure.caption) element.appendChild(make("figcaption", {}, figure.caption));
          return element;
        });
      if (figures.length) {
        const holder = make("div", { className: "study-figures learner-qa-figures" });
        holder.replaceChildren(...figures);
        article.appendChild(holder);
      }
      return article;
    });
    $("study-learner-qa-list").replaceChildren(...nodes);
  }

  function openRelatedStudyCard(cardId) {
    const target = state.studyById.get(cardId);
    if (!target) return;
    $("study-subject").value = target.subjectId || "all";
    refreshStudyTopicOptions();
    $("study-topic").value = target.topic || "all";
    $("study-view").value = "standard";
    $("study-scope").value = "all";
    $("study-easy").value = "off";
    syncStudyEasyControls();
    $("study-recent").value = "off";
    syncStudyRecentControls();
    // 頻出度の絞り込みも外す。外さないと、⑥で結んだ先が「重要論点」だったときに
    // 母集団から落ち、indexOf が -1 になって開けない。
    $("study-frequency-level").value = "all";
    updateStudyViewControls();
    state.studyFiltered = getFilteredStudyCards();
    state.studyCurrent = target;
    state.studyIndex = state.studyFiltered.indexOf(target);
    renderStudyScopeSummary();
    renderStudyCard();
    scrollToPanelCard($("study-card"));
  }

  // 独立教材から既存カードへ戻るための公開deep link。
  // URLの値をselectorやHTMLへ渡さず、読込済みカードIDとの完全一致だけを許可する。
  function requestedStudyCardId(search) {
    const cardId = new URLSearchParams(search || "").get("cardId");
    if (!cardId || cardId.length > 128 || !state.studyById.has(cardId)) return null;
    return cardId;
  }

  function openRequestedStudyCard(search) {
    const cardId = requestedStudyCardId(search);
    if (!cardId) return false;
    activateTab("study");
    requestAnimationFrame(() => openRelatedStudyCard(cardId));
    return true;
  }

  // 通し演習の結果から「間違えた問題のカード」をまとめて渡す入口。?cardIds=a,b,c&from=mock
  // cardId と同じく、読込済みカードIDとの完全一致だけを通し、URLの値をHTMLへ流さない。
  function requestedPickedCardIds(search) {
    const raw = new URLSearchParams(search || "").get("cardIds");
    if (!raw || raw.length > 8000) return [];
    const ids = [];
    raw.split(",").forEach((value) => {
      const id = value.trim();
      if (id && id.length <= 128 && state.studyById.has(id) && !ids.includes(id)) ids.push(id);
    });
    return ids.slice(0, 200);
  }

  function openRequestedPickedCards(search) {
    const ids = requestedPickedCardIds(search);
    if (!ids.length) return false;
    const from = new URLSearchParams(search || "").get("from");
    state.pickedCardIds = ids;
    state.pickedLabel = from === "mock"
      ? "通し演習で間違えた問題のカード"
      : from === "technique" ? "同じ作り方の誤りのカード"
      : from === "practice" ? "本試験形式の練習のカード"
      : from === "slots" ? "問番号ごとの出題傾向のカード" : "指定されたカード";
    const option = $("study-view").querySelector('option[value="picked"]');
    option.hidden = false;
    option.disabled = false;
    option.textContent = state.pickedLabel + "（" + ids.length + "枚）";
    activateTab("study");
    // 「今日の学習」のまま入ると、位置表示の内訳やキューの組み直しが混ざる。全問題に切り替えておく。
    $("study-scope").value = "all";
    $("study-pace-row").hidden = true;
    $("study-view").value = "picked";
    updateStudyViewControls();
    refreshStudyPool();
    return true;
  }

  // 本試験形式の練習（exam-practice/）から、選んだ過去問を渡された順に解く入口。?questionIds=a,b,c&from=practice#quiz
  // URLの値はselectorやHTMLへ渡さず、取得元の問題IDの形だけを通す。読込済みの問題との照合は、過去問タブを読み込んだあと setupQuiz で行う。
  function requestedPickedQuestionIds(search) {
    const raw = new URLSearchParams(search || "").get("questionIds");
    if (!raw || raw.length > 4000) return [];
    const ids = [];
    raw.split(",").forEach((value) => {
      const id = value.trim();
      if (/^goukakudojyo:\d{1,8}$/.test(id) && !ids.includes(id)) ids.push(id);
    });
    return ids.slice(0, 100);
  }

  function openRequestedPickedQuestions(search) {
    const ids = requestedPickedQuestionIds(search);
    if (!ids.length) return false;
    state.pickedQuestionIds = ids;
    activateTab("quiz");
    return true;
  }

  function renderStudyAccuracy() {
    const item = state.studyCurrent;
    const progress = item ? getCardProgress(studyCardId(item)) : cleanCardProgress({});
    formatStudyAccuracy($("study-question-accuracy"), $("study-question-accuracy-detail"), progress);
    const overall = aggregateCardProgress();
    formatStudyAccuracy($("study-overall-accuracy"), $("study-overall-accuracy-detail"), overall);
    const mastered = Boolean(item && isStudyMastered(item));
    $("study-mastery-status").hidden = !mastered;
    $("study-question-accuracy-card").classList.toggle("mastered", mastered);
  }

  function formatStudyAccuracy(rateNode, detailNode, progress) {
    const total = progress.correct + progress.incorrect;
    rateNode.textContent = total ? Math.round(progress.correct / total * 1000) / 10 + "%" : "—";
    detailNode.textContent = total ? "正解 " + progress.correct + "回 / 全" + total + "回答" : "まだ回答がありません";
  }

  function renderStudyProgressDisplays() {
    renderStudyScopeSummary();
    renderStudyGraduatedList();
    if (state.studyCurrent) {
      renderStudyHistory(state.studyCurrent);
      renderStudyBadges(state.studyCurrent);
      renderStudyMarkControls(state.studyCurrent);
    }
    if (state.studyAnswered) renderStudyAccuracy();
  }

  function showNextStudyCard() {
    const currentId = state.studyCurrent ? studyCardId(state.studyCurrent) : null;
    const cards = getFilteredStudyCards();
    state.studyFiltered = cards;
    renderStudyScopeSummary();
    if (isRapidStudyView() && cards.length) {
      const answered = state.rapidLog.length;
      if (answered >= cards.length) {
        stopStudyTimer();
        renderRapidSummary();
        scrollToPanelCard($("rapid-summary"));
        return;
      }
      state.studyCurrent = cards[answered];
      state.studyIndex = answered;
      renderStudyCard();
      scrollToPanelCard($("study-card"));
      requestAnimationFrame(() => $("study-question-heading").focus({ preventScroll: true }));
      return;
    }
    if (!cards.length) {
      state.studyCurrent = null;
      renderStudyCard();
      scrollToPanelCard($("study-empty"));
      requestAnimationFrame(() => $("study-empty-title").focus());
      return;
    }

    const order = $("study-order").value;
    if (order === "weak") {
      const sorted = cards.slice().sort((a, b) => studyWeaknessScore(b) - studyWeaknessScore(a));
      state.studyCurrent = sorted.find((item) => studyCardId(item) !== currentId) || sorted[0];
    } else if (order === "random") {
      const alternatives = cards.filter((item) => studyCardId(item) !== currentId);
      const pool = alternatives.length ? alternatives : cards;
      state.studyCurrent = pool[Math.floor(Math.random() * pool.length)];
    } else {
      const index = cards.findIndex((item) => studyCardId(item) === currentId);
      if (index >= 0) state.studyCurrent = cards[(index + 1) % cards.length];
      else {
        const sourceIndex = state.studyDecks.findIndex((item) => studyCardId(item) === currentId);
        state.studyCurrent = cards.find((item) => state.studyDecks.indexOf(item) > sourceIndex) || cards[0];
      }
    }
    state.studyIndex = cards.indexOf(state.studyCurrent);
    renderStudyCard();
    scrollToPanelCard($("study-card"));
    requestAnimationFrame(() => $("study-question-heading").focus({ preventScroll: true }));
  }

  function studyWeaknessScore(item) {
    const analyzed = state.weaknessTargets.get(studyCardId(item));
    if (isWeaknessStudyView() && analyzed) return safeCount(analyzed.priority);
    const progress = getCardProgress(studyCardId(item));
    if (!progress.correct && !progress.incorrect) return 2;
    return progress.incorrect * 3 - progress.correct;
  }

  function normalizeCardProgress(payload) {
    let raw = payload && (payload.progress || payload.byCard || payload.cards || payload.byQuestion || payload.items);
    if (!raw && payload && typeof payload === "object" && !Array.isArray(payload)) raw = payload;
    const result = {};
    if (Array.isArray(raw)) {
      raw.forEach((entry) => {
        const id = entry && (entry.cardId || entry.questionId || entry.id);
        if (id) result[id] = cleanCardProgress(entry);
      });
    } else if (raw && typeof raw === "object") {
      Object.entries(raw).forEach(([id, entry]) => {
        if (entry && typeof entry === "object") result[id] = cleanCardProgress(entry);
      });
    }
    return result;
  }

  function hasCardProgressSnapshot(payload) {
    return Boolean(payload && (
      Array.isArray(payload) || payload.progress || payload.byCard || payload.cards ||
      payload.byQuestion || payload.items
    ));
  }

  function cleanCardProgress(entry) {
    const cleaned = {
      correct: safeCount(entry && entry.correct),
      incorrect: safeCount(entry && entry.incorrect),
      lastAnsweredAt: entry && entry.lastAnsweredAt || null,
      medianResponseMs: safeMs(entry && entry.medianResponseMs),
      responseSamples: safeCount(entry && entry.responseSamples),
      // 卒業・絶対覚えた・自信度。サーバーが正で、未送信の回答だけ手元で足す。
      certain: Boolean(entry && entry.certain),
      certainAt: entry && entry.certainAt || null,
      resetAt: entry && entry.resetAt || null,
      resetCount: safeCount(entry && entry.resetCount),
      sinceResetCorrect: safeCount(entry && entry.sinceResetCorrect),
      sinceResetIncorrect: safeCount(entry && entry.sinceResetIncorrect),
      graduatedTimes: safeCount(entry && entry.graduatedTimes),
      lastGraduatedAt: entry && entry.lastGraduatedAt || null,
      lastConfidence: entry && entry.lastConfidence || null
    };
    recomputeMastery(cleaned);
    return cleaned;
  }

  function recomputeMastery(entry) {
    entry.masteryScore = entry.sinceResetCorrect - entry.sinceResetIncorrect;
    entry.mastered = entry.masteryScore >= MASTERY_SCORE;
    // 「絶対覚えた」は全リセットの対象外なので、習得済みとは別に卒業扱いにする
    entry.graduated = entry.mastered || entry.certain;
  }

  function safeMs(value) {
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 ? Math.round(number) : null;
  }

  function secondsLabel(ms) {
    return ms === null || ms === undefined ? "—" : (ms / 1000).toFixed(1) + "秒";
  }

  function getCardProgress(cardId) {
    return state.cardProgress[cardId] || cleanCardProgress({});
  }

  function rebuildCardProgress() {
    const progress = {};
    Object.entries(state.cardServerProgress).forEach(([id, entry]) => { progress[id] = cleanCardProgress(entry); });
    state.cardPendingAttempts.forEach((attempt) => applyCardAttempt(progress, attempt));
    state.cardProgress = progress;
  }

  function applyCardAttempt(progress, attempt) {
    const item = state.studyById.get(attempt.cardId);
    if (!item) return;
    // 2026-07-30に方針を変えた。回答はカードIDだけで数える。答えたあとに
    // A・B・C・正解を直しても、未送信のまま残った回答をそのまま履歴へ入れる。
    const entry = progress[attempt.cardId] || cleanCardProgress({});
    if (attempt.selectedAnswer === Boolean(item.correct)) {
      entry.correct += 1;
      entry.sinceResetCorrect += 1;
    } else {
      entry.incorrect += 1;
      entry.sinceResetIncorrect += 1;
    }
    entry.lastAnsweredAt = attempt.answeredAt || entry.lastAnsweredAt;
    recomputeMastery(entry);
    progress[attempt.cardId] = entry;
  }

  function aggregateCardProgress() {
    return state.studyDecks.reduce((total, item) => {
      const progress = getCardProgress(studyCardId(item));
      total.correct += progress.correct;
      total.incorrect += progress.incorrect;
      return total;
    }, cleanCardProgress({}));
  }

  // 卒業・絶対覚えた・自信度は本人が押した瞬間の一度きりの記録なので、回答のように
  // 端末へ溜めて再送しない。送れなかったときは、その場で失敗として見せる。
  // FSRSの4評価。**Again だけが「思い出せなかった」**で、Hard・Good・Easy はどれも
  // 思い出せた側である。「自信の強さ」ではなく「どれだけ苦労して思い出したか」を選ぶ。
  const STUDY_RATINGS = ["again", "hard", "good", "easy"];
  const STUDY_RATING_LABELS = {
    again: "わからなかった", hard: "かなり迷った",
    good: "普通にわかった", easy: "即答できた"
  };

  function isStudyPanelActive() {
    return $("panel-study") && !$("panel-study").hidden
      && state.studyAnswered && !state.studyRevealedOnly
      && !$("study-answer-panel").hidden;
  }

  function chooseStudyRating(rating) {
    if (!STUDY_RATINGS.includes(rating)) return;
    if (!state.studyLastAttemptId || !state.studyCurrent) return;
    // 誤答はサーバー側で Again として扱う。選び直させない。
    if (state.studyLastCorrect === false) return;
    document.querySelectorAll("[data-study-confidence]").forEach((node) => {
      node.setAttribute("aria-pressed", String(node.dataset.studyConfidence === rating));
    });
    sendCardMark({
      action: "confidence",
      cardId: studyCardId(state.studyCurrent),
      confidence: rating,
      attemptEventId: state.studyLastAttemptId,
      statusNode: $("study-confidence-status"),
      message: "「" + STUDY_RATING_LABELS[rating] + "」で記録しました。次に出る日が決まります。"
    });
  }

  // 各ボタンに、その評価を選んだときの次回間隔を出す。
  function renderStudyRatingIntervals(item) {
    const cardId = studyCardId(item);
    document.querySelectorAll("[data-rating-interval]").forEach((node) => {
      node.textContent = "";
    });
    fetchJson("api/rating-preview?cardId=" + encodeURIComponent(cardId))
      .then((data) => {
        // 取得中に次のカードへ進んでいたら書かない。
        if (!state.studyCurrent || studyCardId(state.studyCurrent) !== cardId) return;
        const intervals = data.intervals || {};
        document.querySelectorAll("[data-rating-interval]").forEach((node) => {
          node.textContent = intervals[node.dataset.ratingInterval] || "";
        });
      })
      .catch(() => {
        // 目安が出なくても評価は選べる。落とさない。
      });
  }

  async function sendCardMark(options) {
    const status = options.statusNode;
    if (status) { status.textContent = "保存中…"; status.className = "study-mark-status saving"; }
    try {
      const snapshot = await postJson(API + "/card-marks", {
        eventId: "card-mark-" + uuid(),
        sessionId: state.sessionId,
        studyDeckId: state.activeStudyDeck && state.activeStudyDeck.id || undefined,
        cardId: options.cardId,
        action: options.action,
        scope: options.scope || "card",
        confidence: options.confidence,
        attemptEventId: options.attemptEventId,
        markedAt: new Date().toISOString(),
        appVersion: APP_VERSION
      });
      if (hasCardProgressSnapshot(snapshot)) state.cardServerProgress = normalizeCardProgress(snapshot);
      rebuildCardProgress();
      renderStudyProgressDisplays();
      // 解いている途中のカードで押したときは、読みかけの解説を消さないよう出題プールを
      // 組み直さない。次へ進んだ時点で showNextStudyCard が新しいプールを使う。
      if (options.refreshPool) refreshStudyPool();
      if (status) { status.textContent = options.message; status.className = "study-mark-status saved"; }
    } catch (error) {
      console.warn("卒業・自信度の記録を保存できません", error);
      if (status) {
        status.textContent = "保存できませんでした。通信を確認してもう一度押してください。";
        status.className = "study-mark-status error";
      }
    }
  }

  function isStudyMastered(item) {
    return getCardProgress(studyCardId(item)).mastered;
  }

  // 「絶対覚えた」はおまかせ・苦手から外すための印。永久非表示ではなく、
  // 「全問題を出す」と「卒業済みだけ」には習得済みと同様に必ず含める。
  function isStudyCertain(item) {
    return getCardProgress(studyCardId(item)).certain;
  }

  function isStudyGraduated(item) {
    return getCardProgress(studyCardId(item)).graduated;
  }

  function studyScopePool(cards) {
    const scope = $("study-scope").value;
    if (scope === "graduated") return cards.filter(isStudyGraduated);
    // 利用者の明示仕様: 「全問題」は文字どおり全カード。名称から誤解して、
    // 「絶対覚えた」をここで除外しない。普段の周回から外すのはreview側だけ。
    if (scope === "all") return cards;
    if (scope === "today") return todayQueuePool(cards);
    return cards.filter((item) => !isStudyGraduated(item));
  }

  // 「今日の学習」はサーバー側の py-fsrs が決めた順で出す。
  // 期日が来たものを古い順に、足りない分を未回答のカードで埋めた並びが降ってくる。
  // 取得前は空にしておき、届いたら refreshStudyPool でこの順に差し替える。
  function todayQueuePool(cards) {
    const order = state.todayQueue;
    if (!order || !order.length) return [];
    const byId = new Map(cards.map((item) => [studyCardId(item), item]));
    // キューはサーバーで組んだ時点のもの。そのあと「絶対覚えた」を押しても
    // 取り直していないので、ここで今の状態を見て外す。外さないと、
    // 1枚しか残っていないときに次を押しても同じカードが出続ける。
    return order
      .map((id) => byId.get(id))
      .filter((item) => item && !isStudyCertain(item));
  }

  // 1日の量。実データ（はじめて約90秒・復習約25秒）から逆算した組み合わせ。
  // 復習は溜まるとこなすしかないので、絞れるのは「はじめて」の枚数のほうである。
  const TODAY_PACE = {
    light: { newLimit: 6, limit: 20, label: "軽め（15分）" },
    normal: { newLimit: 12, limit: 40, label: "ふつう（30分）" },
    heavy: { newLimit: 25, limit: 80, label: "しっかり（60分）" },
    // 受験日まで3週間を切ってから始める一巡用（2026-10-22に追加）。復習が増えても
    // はじめての30枚が押し出されにくいよう、合計の上限を広めにとる。
    sprint: { newLimit: 30, limit: 120, label: "追い込み（70分）" },
    reviewOnly: { newLimit: 0, limit: 60, label: "復習だけ" }
  };
  // 期日ぎれが溜まっている日は、はじめての枚数より合計がずっと多くなる。
  // その理由を出さないと「軽めを選んだのに19枚出た」としか見えない。
  const TODAY_PACE_KEY = "gyousei-lab:todayPace";
  const STUDY_KIND_KEY = "gyousei-lab:studyKind";
  const STUDY_FREQ_KEY = "gyousei-lab:studyFrequency";
  // 本試験の配点（300点満点）。択一1問4点、多肢選択1問8点、記述1問20点。
  // 合格基準は総得点180点・法令等122点・基礎知識24点。
  // どこへ時間を使うかの判断に使うので、科目を選ぶ場所に出す。
  // 人間向けの正本は static/score-plan.html。数字を変えるならあちらも直す。
  const SUBJECT_POINTS = {
    "administrative-law": { total: 112, detail: "択一19問76点＋多肢2問16点＋記述1問20点" },
    "civil-law": { total: 76, detail: "択一9問36点＋記述2問40点" },
    "general-knowledge": { total: 56, detail: "14問56点（24点以上で足切り回避）" },
    "constitutional-law": { total: 28, detail: "択一5問20点＋多肢1問8点" },
    "commercial-law": { total: 20, detail: "択一5問20点" },
    "legal-foundations": { total: 8, detail: "択一2問8点" }
  };
  // server.py の FREQUENCY_RANK と同じ語彙・同じ並び（低い順）。片方だけ増やさない。
  // 「このラベル以上」で絞るので、順番が入れ替わると同じ指定が別の母集団を指す。
  const FREQUENCY_RANK = ["未出題", "重要論点", "繰り返し出題", "頻出", "最頻出"];

  function studyFrequencyFloor() {
    const value = $("study-frequency-level").value;
    const index = FREQUENCY_RANK.indexOf(value);
    return index < 0 ? -1 : index;   // -1 = すべて
  }

  function todayPace() {
    const stored = (() => {
      try { return localStorage.getItem(TODAY_PACE_KEY); } catch (_) { return null; }
    })();
    return TODAY_PACE[stored] ? stored : "light";
  }

  // 1文字ごとにサーバーを叩かないよう、打ち終わりを待ってからまとめて取り直す。
  let todayQueueReloadTimer = null;
  function scheduleTodayQueueReload() {
    if (todayQueueReloadTimer) clearTimeout(todayQueueReloadTimer);
    todayQueueReloadTimer = setTimeout(() => {
      todayQueueReloadTimer = null;
      loadTodayQueue();
    }, 350);
  }

  async function loadTodayQueue() {
    // 取得中の要求があっても、あとから来た要求を捨てない。捨てると、先に投げた
    // 「すべて」の応答が返ってきたときに、あとで選んだ科目のキューが古いIDで
    // 上書きされ、その科目に期日ぎれがあるのに空に見える。
    // 代わりに通し番号を持ち、**いちばん新しい要求の応答だけを採る**。
    const token = ++state.todayQueueToken;
    state.todayQueueLoading = true;
    $("study-scope-summary").textContent = "今日の学習を組み立てています…";
    const pace = TODAY_PACE[todayPace()];
    try {
      // 画面の絞り込みをそのままキューへ渡す。渡さないと、サーバーは全カードから
      // その日の枠を配ってしまい、選んだ科目に期日ぎれがあるのに空に見える。
      const kind = $("study-kind").value;
      const subject = $("study-subject").value;
      const topic = $("study-topic").value;
      const params = ["limit=" + pace.limit, "newLimit=" + pace.newLimit];
      if (kind !== "all") params.push("learningType=" + encodeURIComponent(kind));
      if (subject !== "all") params.push("subjectId=" + encodeURIComponent(subject));
      if (topic !== "all") params.push("topic=" + encodeURIComponent(topic));
      const frequency = $("study-frequency-level").value;
      if (frequency !== "all") params.push("minFrequency=" + encodeURIComponent(frequency));
      const search = String($("study-search").value || "").trim();
      if (search) params.push("search=" + encodeURIComponent(search));
      const data = await fetchJson("api/study-queue?" + params.join("&"));
      if (token !== state.todayQueueToken) return;   // もっと新しい要求が出ている
      state.todayQueue = Array.isArray(data.cardIds) ? data.cardIds : [];
      state.todayQueueStates = new Map((Array.isArray(data.items) ? data.items : [])
        .map((item) => [item.cardId, item.state]));
      state.todayQueueCounts = data.counts || null;
      state.todayQueueNextDueAt = data.nextDueAt || null;
      state.todayQueueError = null;
    } catch (error) {
      if (token !== state.todayQueueToken) return;
      state.todayQueue = [];
      state.todayQueueStates = null;
      state.todayQueueCounts = null;
      state.todayQueueError = error && error.message ? error.message : "取得できませんでした";
    } finally {
      if (token === state.todayQueueToken) {
        state.todayQueueLoading = false;
        refreshStudyPool();
      }
    }
  }

  function queueCardAttempt(attempt) {
    if (state.cardPendingAttempts.some((item) => item.attemptId === attempt.attemptId)) return;
    state.cardPendingAttempts.push(attempt);
    $("study-save-status").className = "save-status";
    try {
      localStorage.setItem(CARD_PENDING_PREFIX + attempt.attemptId, JSON.stringify(attempt));
      setCardStorageStatus("サーバーへ保存中…", "saving");
    } catch (_) {
      setCardStorageStatus("回答は反映済み・端末への一時保存に失敗", "error");
    }
  }

  function loadCardPendingAttempts() {
    const attempts = [];
    try {
      const keys = [];
      for (let index = 0; index < localStorage.length; index += 1) {
        const key = localStorage.key(index);
        if (key && key.startsWith(CARD_PENDING_PREFIX)) keys.push(key);
      }
      keys.forEach((key) => {
        try {
          const attempt = normalizeCardPendingAttempt(JSON.parse(localStorage.getItem(key)));
          if (attempt) attempts.push(attempt);
          else quarantineCardAttempt({ attemptId: key.slice(CARD_PENDING_PREFIX.length) }, "invalid local data");
        } catch (_) {
          quarantineCardAttempt({ attemptId: key.slice(CARD_PENDING_PREFIX.length) }, "invalid JSON");
        }
      });
    } catch (_) { /* localStorage unavailable */ }
    return attempts.sort((a, b) => String(a.answeredAt).localeCompare(String(b.answeredAt)));
  }

  function normalizeCardPendingAttempt(attempt) {
    if (!attempt || typeof attempt !== "object") return null;
    const attemptId = attempt.attemptId || attempt.eventId;
    if (typeof attemptId !== "string" || typeof attempt.cardId !== "string" ||
        typeof attempt.selectedAnswer !== "boolean" || typeof attempt.answeredAt !== "string") return null;
    return Object.assign({}, attempt, { attemptId, eventId: attempt.eventId || attemptId });
  }

  function scheduleCardPendingSync() {
    state.cardSaveChain = state.cardSaveChain
      .catch((error) => console.warn("前回の学習カード保存を再開します", error))
      .then(() => syncCardPendingAttempts());
  }

  async function syncCardPendingAttempts() {
    if (!state.cardPendingAttempts.length) {
      if (state.cardStorageMode === "server") setCardStorageStatus("サーバーに保存", "saved");
      return true;
    }
    if (!navigator.onLine) {
      setCardStorageStatus("未送信 " + state.cardPendingAttempts.length + "件・通信復帰後に再送", "pending");
      return false;
    }

    setCardStorageStatus("サーバーへ保存中…", "saving");
    let savedAny = false;
    while (state.cardPendingAttempts.length) {
      const attempt = state.cardPendingAttempts[0];
      try {
        const snapshot = await postJson(API + "/card-attempts", attempt);
        state.cardPendingAttempts.shift();
        removeCardPendingAttempt(attempt.attemptId);
        if (hasCardProgressSnapshot(snapshot)) state.cardServerProgress = normalizeCardProgress(snapshot);
        else applyCardAttempt(state.cardServerProgress, attempt);
        state.cardStorageMode = "server";
        savedAny = true;
        rebuildCardProgress();
        renderStudyProgressDisplays();
      } catch (error) {
        if (isPermanentCardAttemptError(error)) {
          state.cardPendingAttempts.shift();
          quarantineCardAttempt(attempt, "API " + error.status);
          rebuildCardProgress();
          renderStudyProgressDisplays();
          // カードを直したあとに届いた回答も、サーバーはカードIDで受け取るようになった。
          // ここへ来るのは形式不正など本当に送れない場合だけ。
          refreshStudyPool();
          $("study-save-status").className = "save-status error";
          $("study-save-status").textContent = "この回答はサーバーに送れませんでした。再送を止め、端末内の要確認データへ移しました。";
          continue;
        }
        state.cardStorageMode = "pending";
        setCardStorageStatus("未送信 " + state.cardPendingAttempts.length + "件・次回再送", "pending");
        $("study-save-status").className = "save-status error";
        $("study-save-status").textContent = "答えは表示しました。履歴は一時保存し、通信が戻ったときに自動送信します。";
        console.warn("学習カードの回答履歴をまだ送信できません", error);
        return false;
      }
    }
    if (savedAny) await loadWeaknessAnalysis();
    setCardStorageStatus(countCardFailedAttempts() ? "サーバー保存・要確認データあり" : "サーバーに保存", countCardFailedAttempts() ? "error" : "saved");
    if (!$("study-save-status").classList.contains("error")) $("study-save-status").textContent = "回答履歴をサーバーに保存しました。";
    return true;
  }

  // 何度送っても通らない回答か。APIが断るときは、必ず {"error": …} のJSONが付く。
  // APIが止まっている間は、nginx がJSONでない404を返す。それは「いまは送れない」だけなので、残して送り直す。
  function isPermanentCardAttemptError(error) {
    if (!(error && error.payload && error.payload.error)) return false;
    const status = Number(error && error.status);
    return status >= 400 && status < 500 && status !== 408 && status !== 429;
  }

  function removeCardPendingAttempt(attemptId) {
    try { localStorage.removeItem(CARD_PENDING_PREFIX + attemptId); } catch (_) { /* no-op */ }
  }

  function quarantineCardAttempt(attempt, reason) {
    const attemptId = attempt && (attempt.attemptId || attempt.eventId) || "invalid-" + uuid();
    removeCardPendingAttempt(attemptId);
    try {
      localStorage.setItem(CARD_FAILED_PREFIX + attemptId, JSON.stringify({
        failedAt: new Date().toISOString(), reason, attempt
      }));
    } catch (_) { /* no-op */ }
  }

  function countCardFailedAttempts() {
    try {
      let count = 0;
      for (let index = 0; index < localStorage.length; index += 1) {
        const key = localStorage.key(index);
        if (key && key.startsWith(CARD_FAILED_PREFIX)) count += 1;
      }
      return count;
    } catch (_) { return 0; }
  }

  function setCardStorageStatus(text, status) {
    $("study-storage-status").textContent = text;
    $("study-storage-status").className = "study-storage " + status;
  }

  function studyCardId(item) { return String(item && (item.cardId || item.id) || ""); }

  // カードIDの表示。IDは ?cardId= の入口（requestedStudyCardId）へのリンクにし、
  // 左の「カードID」の文字を押すとIDだけをクリップボードへ写す（2026-11-06に利用者が依頼）。
  function setCardIdLink(prefix, cardId) {
    $(prefix + "-card-id").textContent = cardId;
    const link = $(prefix + "-card-id-link");
    if (cardId) link.href = "./?cardId=" + encodeURIComponent(cardId) + "#study";
    else link.removeAttribute("href");
  }

  // LANのhttpは安全なコンテキストではないので navigator.clipboard が無い。そのときは
  // 画面外のtextareaを選んで execCommand("copy") で写す。
  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try { await navigator.clipboard.writeText(text); return true; } catch (_) { /* 下の方法へ */ }
    }
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "-1000px";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (_) { ok = false; }
    area.remove();
    return ok;
  }

  function bindCardIdCopy() {
    document.querySelectorAll("[data-copy-card-id]").forEach((button) => {
      button.addEventListener("click", async () => {
        const cardId = $(button.dataset.copyCardId).textContent.trim();
        if (!cardId) return;
        const ok = await copyText(cardId);
        button.textContent = ok ? "コピーしました" : "コピーできませんでした";
        button.classList.toggle("copied", ok);
        clearTimeout(button._copyTimer);
        button._copyTimer = setTimeout(() => {
          button.textContent = "カードID";
          button.classList.remove("copied");
        }, 1500);
      });
    });
  }

  // ---- カードの編集・書き出し・取り込み ------------------------------------
  // 保存はAPIが正本を書き換えてbundleを作り直す。検証はサーバー側（card_edit.py）が
  // 正本なので、ここでは形の整形だけを行い、通らなかった理由はそのまま画面へ出す。

  // 1行のテキスト / 複数行のテキスト / JSONで編集する項目、の3種類に分ける
  const EDITOR_TEXT = [
    ["topic", "分野（topic）", "line"],
    ["subtopic", "論点（subtopic）", "line"],
    ["variants.a", "A 標準問題文（過去問の肢の原文。!! は使えません）", "area"],
    ["variants.b", "B1 やさしい言い換え", "area"],
    ["variants.bCasual", "B2 もうひとつの言い方", "area"],
    ["variants.bCasualStyle", "B2の型（用語からほどく／条件を並べる など）", "line"],
    ["variants.c", "C 短い読み替え", "area"],
    ["correction", "正しい形で覚えると（条文番号付きで）", "area"],
    ["memoryPoint", "一言で覚える", "area"],
    ["explanations.normal", "① 普通の解説", "area"],
    ["explanations.deepDive.background", "② 制度の背景・理由", "area"],
    ["explanations.deepDive.trap", "② 試験のひっかけ", "area"],
    ["explanations.deepDive.example", "② 具体的な場面", "area"],
    ["explanations.commonSense", "④ 常識力", "area"]
  ];
  const EDITOR_JSON = [
    ["legalBasis", "③ 根拠資料（[{\"label\":\"…\",\"url\":\"https://…\"}]）"],
    ["crossFieldComparisons", "⑥ 似た制度・他分野との違い"],
    ["comparisonTable", "⑦ 法律ごとの結論くらべ（2〜4行）"],
    ["figures", "⑧ 解説図（src は assets/card-figures/ の下だけ）"],
    ["learnerQa", "⑨ 質問ノート（[{\"id\",\"askedAt\":\"YYYY-MM-DD\",\"question\",\"answer\",\"figures\"}]）"]
  ];

  function dig(source, path) {
    return path.split(".").reduce((value, key) => (value == null ? undefined : value[key]), source);
  }

  function plant(target, path, value) {
    const keys = path.split(".");
    let cursor = target;
    keys.slice(0, -1).forEach((key) => {
      if (typeof cursor[key] !== "object" || cursor[key] === null) cursor[key] = {};
      cursor = cursor[key];
    });
    cursor[keys[keys.length - 1]] = value;
  }

  function currentToolCard() {
    const panel = document.querySelector(".tab-panel:not([hidden])");
    if (panel && panel.dataset.panel === "cards") return state.cards[state.cardIndex] || null;
    return state.studyCurrent || null;
  }

  function bindCardTools() {
    document.querySelectorAll("[data-card-tool]").forEach((button) => {
      button.addEventListener("click", () => {
        const card = currentToolCard();
        if (!card) return;
        const action = button.dataset.cardTool;
        if (action === "edit") openCardEditor(studyCardId(card));
        else if (action === "export") exportCardJson(card);
        else startCardImport(studyCardId(card));
      });
    });
    $("card-editor-save").addEventListener("click", saveCardEditor);
    $("card-editor-download").addEventListener("click", () => downloadJson(
      buildExchangeJson(state.editorCardId, collectEditorValues()),
      "card-" + state.editorCardId + "-edited.json"
    ));
    $("card-editor-revert").addEventListener("click", () => {
      if (state.editorOriginal) { fillEditorFields(state.editorOriginal); growEditorTextareas(); }
      setEditorStatus("編集前の内容に戻しました。まだ保存していません。", "");
    });
    $("card-import-file").addEventListener("change", handleImportFile);
    $("card-import-continue").addEventListener("click", () => {
      $("card-import").close();
      openCardEditor(state.importCardId, state.importEditable);
    });
  }

  // ---- 書き出し ----
  function cardReadonlyBlock(card) {
    const refs = (card.relatedPastQuestions || []).map((ref) => {
      const evidence = state.evidenceById.get(ref.choiceId) || {};
      return {
        choiceId: ref.choiceId,
        relation: ref.relation,
        eraYear: evidence.eraYear,
        questionNumber: evidence.questionNumber,
        choiceLabel: evidence.choiceLabel,
        text: evidence.statementText || evidence.officialOriginalText
      };
    });
    return {
      subjectId: card.subjectId,
      category: card.category,
      clusterId: card.clusterId,
      frequency: card.frequency,
      sourceRefs: card.sourceRefs,
      relatedPastQuestions: refs
    };
  }

  function buildExchangeJson(cardId, editable, readonly) {
    return {
      schemaVersion: "gyousei-card-exchange@1",
      exportedAt: new Date().toISOString(),
      examLawAsOf: state.overview.bundle && state.overview.bundle.legalAsOf || "2026-04-01",
      cards: [readonly ? { id: cardId, editable, readonly } : { id: cardId, editable }]
    };
  }

  function downloadJson(payload, filename) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2) + "\n"], { type: "application/json" }));
    const anchor = make("a", { href: url, download: filename });
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  async function exportCardJson(card) {
    const cardId = studyCardId(card);
    try {
      // 画面のカードはbundleの投影なので、書き出しは正本そのものを取りに行く
      const source = await fetchJson(API + "/card-source?cardId=" + encodeURIComponent(cardId));
      downloadJson(
        buildExchangeJson(cardId, source.editable, cardReadonlyBlock(card)),
        "card-" + cardId + ".json"
      );
    } catch (error) {
      window.alert("書き出せませんでした: " + (error && error.message || error));
    }
  }

  // ---- 取り込み ----
  function startCardImport(cardId) {
    state.importTargetId = cardId;
    const input = $("card-import-file");
    input.value = "";
    input.click();
  }

  function readImportedEditable(document_) {
    if (!document_ || typeof document_ !== "object") return null;
    if (Array.isArray(document_.cards)) {
      const entry = document_.cards.find((c) => studyCardId(c) === state.importTargetId) || document_.cards[0];
      return entry ? { id: studyCardId(entry) || state.importTargetId, editable: entry.editable || entry } : null;
    }
    if (document_.editable) return { id: document_.id || state.importTargetId, editable: document_.editable };
    return { id: document_.id || state.importTargetId, editable: document_ };
  }

  async function handleImportFile(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    let parsed;
    try {
      parsed = JSON.parse(await file.text());
    } catch (error) {
      window.alert("JSONとして読めませんでした: " + (error && error.message || error));
      return;
    }
    const incoming = readImportedEditable(parsed);
    if (!incoming || !incoming.editable || typeof incoming.editable !== "object") {
      window.alert("カードの中身（editable）が見つかりませんでした。");
      return;
    }
    const known = EDITOR_TEXT.map(([path]) => path.split(".")[0]).concat(EDITOR_JSON.map(([key]) => key), ["correct"]);
    const editable = {};
    Object.entries(incoming.editable).forEach(([key, value]) => { if (known.includes(key)) editable[key] = value; });
    if (!Object.keys(editable).length) {
      window.alert("編集できる項目が入っていませんでした。");
      return;
    }
    try {
      const source = await fetchJson(API + "/card-source?cardId=" + encodeURIComponent(state.importTargetId));
      state.importCardId = state.importTargetId;
      state.importEditable = Object.assign({}, source.editable, editable);
      renderImportConfirmation(incoming.id, source.editable, editable, file.name);
      $("card-import").showModal();
    } catch (error) {
      window.alert("取り込めませんでした: " + (error && error.message || error));
    }
  }

  function excerpt(value) {
    const text = typeof value === "string" ? value : JSON.stringify(value);
    return text === undefined ? "（なし）" : (text.length > 220 ? text.slice(0, 220) + "…" : text);
  }

  function renderImportConfirmation(incomingId, current, incoming, filename) {
    const idMismatch = incomingId && incomingId !== state.importTargetId;
    $("card-import-subtitle").textContent =
      filename + " から " + state.importTargetId + " へ取り込みます。";
    const nodes = [];
    if (idMismatch) {
      nodes.push(make("p", { className: "card-dialog-warn" },
        "ファイルのカードIDは " + incomingId + " ですが、いま開いているのは " + state.importTargetId + " です。取り込むと " + state.importTargetId + " が書き換わります。"));
    }
    // variants や explanations は入れ子なので、葉まで下りて比べる。
    // まるごとJSONで出すと、どこが変わったのか読み取れない。
    const changed = [];
    const walk = (path, before, after) => {
      const plain = (v) => v && typeof v === "object" && !Array.isArray(v);
      if (plain(before) || plain(after)) {
        const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
        keys.forEach((key) => walk(path ? path + "." + key : key, (before || {})[key], (after || {})[key]));
        return;
      }
      if (JSON.stringify(before) !== JSON.stringify(after)) changed.push({ path, before, after });
    };
    Object.keys(incoming).forEach((key) => walk(key, current[key], incoming[key]));
    nodes.push(make("p", { className: "card-dialog-note" },
      changed.length ? changed.length + "か所が変わります。" : "現在の内容と同じです。変わるところはありません。"));
    changed.forEach((entry) => {
      const block = make("section", { className: "import-diff" });
      block.appendChild(make("h3", {}, entry.path));
      block.appendChild(make("p", { className: "import-before" }, "今: " + excerpt(entry.before)));
      block.appendChild(make("p", { className: "import-after" }, "取り込む内容: " + excerpt(entry.after)));
      nodes.push(block);
    });
    $("card-import-body").replaceChildren(...nodes);
  }

  // ---- 編集フォーム ----
  async function openCardEditor(cardId, prefilled) {
    try {
      const source = await fetchJson(API + "/card-source?cardId=" + encodeURIComponent(cardId));
      state.editorCardId = cardId;
      state.editorOriginal = source.editable;
      state.editorFigureChoices = source.figureChoices || [];
      buildEditorFields();
      fillEditorFields(prefilled || source.editable);
      $("card-editor-subtitle").textContent =
        cardId + (prefilled ? "（取り込んだ内容を入れてあります。確認して保存してください）" : "");
      setEditorStatus(prefilled ? "取り込んだ内容です。まだ保存していません。" : "", "");
      showEditorProblems([]);
      $("card-editor").showModal();
      growEditorTextareas();
    } catch (error) {
      window.alert("編集画面を開けませんでした: " + (error && error.message || error));
    }
  }

  function buildEditorFields() {
    const nodes = [];
    const correct = make("label", { className: "editor-field" });
    correct.appendChild(make("span", {}, "この文章の正しい判定"));
    const select = make("select", { id: "editor-correct" });
    select.appendChild(make("option", { value: "true" }, "○ 合っている"));
    select.appendChild(make("option", { value: "false" }, "× 間違っている"));
    correct.appendChild(select);
    nodes.push(correct);

    EDITOR_TEXT.forEach(([path, label, kind]) => {
      const field = make("label", { className: "editor-field" });
      field.appendChild(make("span", {}, label));
      const control = kind === "line"
        ? make("input", { type: "text", dataset: { editorPath: path } })
        : make("textarea", { rows: 4, dataset: { editorPath: path } });
      if (kind !== "line") control.addEventListener("input", () => growTextarea(control));
      field.appendChild(control);
      nodes.push(field);
    });

    const highlights = make("label", { className: "editor-field" });
    highlights.appendChild(make("span", {}, "⑤で色を付ける語（1行に1語。過去問の肢に出てくる言葉だけ）"));
    highlights.appendChild(make("textarea", { rows: 4, id: "editor-highlights" }));
    nodes.push(highlights);

    EDITOR_JSON.forEach(([key, label]) => {
      const field = make("label", { className: "editor-field" });
      const caption = make("span", {}, label);
      if (key === "figures" && state.editorFigureChoices.length) {
        caption.appendChild(make("small", { className: "editor-hint" },
          "使える画像: " + state.editorFigureChoices.map((s) => s.split("/").pop()).join(" / ")));
      }
      field.appendChild(caption);
      field.appendChild(make("textarea", { rows: 5, className: "editor-json", dataset: { editorJson: key } }));
      nodes.push(field);
    });
    $("card-editor-fields").replaceChildren(...nodes);
  }

  function fillEditorFields(editable) {
    $("editor-correct").value = editable.correct === false ? "false" : "true";
    EDITOR_TEXT.forEach(([path]) => {
      const input = document.querySelector(`[data-editor-path="${path}"]`);
      if (input) input.value = dig(editable, path) || "";
    });
    $("editor-highlights").value = (editable.evidenceHighlights || []).join("\n");
    EDITOR_JSON.forEach(([key]) => {
      const area = document.querySelector(`[data-editor-json="${key}"]`);
      if (!area) return;
      const value = editable[key];
      area.value = value === undefined ? "" : JSON.stringify(value, null, 2);
    });
  }

  function growEditorTextareas() {
    // ダイアログを開く前は高さを測れないので、表示してから実行する
    document.querySelectorAll("#card-editor textarea").forEach(growTextarea);
  }

  function growTextarea(area) {
    area.style.height = "auto";
    area.style.height = Math.min(460, Math.max(76, area.scrollHeight + 4)) + "px";
  }

  function collectEditorValues() {
    const editable = { correct: $("editor-correct").value === "true" };
    EDITOR_TEXT.forEach(([path]) => {
      const input = document.querySelector(`[data-editor-path="${path}"]`);
      if (input) plant(editable, path, input.value);
    });
    const highlights = $("editor-highlights").value.split("\n").map((s) => s.trim()).filter(Boolean);
    editable.evidenceHighlights = highlights;
    EDITOR_JSON.forEach(([key]) => {
      const area = document.querySelector(`[data-editor-json="${key}"]`);
      if (!area) return;
      const raw = area.value.trim();
      if (!raw) { editable[key] = key === "comparisonTable" ? undefined : []; return; }
      editable[key] = JSON.parse(raw);
    });
    if (editable.comparisonTable === undefined) delete editable.comparisonTable;
    return editable;
  }

  function showEditorProblems(problems) {
    const box = $("card-editor-problems");
    box.replaceChildren(...problems.map((text) => make("p", {}, text)));
    box.hidden = !problems.length;
  }

  function setEditorStatus(text, className) {
    const status = $("card-editor-status");
    status.textContent = text;
    status.className = "card-dialog-status " + (className || "");
  }

  async function saveCardEditor() {
    let editable;
    try {
      editable = collectEditorValues();
    } catch (error) {
      showEditorProblems(["JSONの欄が読めません: " + (error && error.message || error)]);
      return;
    }
    showEditorProblems([]);
    setEditorStatus("保存してbundleを作り直しています…", "saving");
    $("card-editor-save").disabled = true;
    try {
      const result = await postJson(API + "/card-source", { cardId: state.editorCardId, editable });
      if (result.unchanged) {
        setEditorStatus("変わっていないので、そのままにしました。", "");
        return;
      }
      applySavedCard(result.card);
      state.editorOriginal = editable;
      setEditorStatus("保存しました。画面に反映済みです。", "saved");
    } catch (error) {
      showEditorProblems(String(error && error.message || error).split("; "));
      setEditorStatus("保存していません。上の指摘を直してください。", "error");
    } finally {
      $("card-editor-save").disabled = false;
    }
  }

  function applySavedCard(card) {
    if (!card) return;
    const cardId = studyCardId(card);
    const replace = (list) => {
      const index = list.findIndex((item) => studyCardId(item) === cardId);
      if (index >= 0) list[index] = card;
    };
    replace(state.studyDecks);
    replace(state.cards);
    state.studyById.set(cardId, card);
    state.studySearchIndex.delete(cardId);
    if (state.studyCurrent && studyCardId(state.studyCurrent) === cardId) {
      state.studyCurrent = card;
      if (state.studyAnswered) {
        // renderStudyCard は回答前の状態へ戻してしまうので、回答済みのときは
        // 出題面の文だけ差し替えて、解説側は同じ判定のまま描き直す。
        const variants = card.variants || {};
        setRichText($("study-variant-a"), variants.a || "");
        setRichText($("study-variant-b"), variants.b || "");
        setRichText($("study-variant-b-casual"), variants.bCasual || variants.b || "");
        $("study-variant-b-style").textContent = variants.bCasualStyle || "やわらかくほどく";
        setRichText($("study-variant-c"), variants.c || "");
        $("study-subtopic").textContent = card.subtopic || "";
        renderStudyHints(card);
        const selected = state.studyLastSelected;
        renderStudyAnswer(card, selected, selected === Boolean(card.correct));
      } else {
        renderStudyCard();
      }
    }
    if (state.cards[state.cardIndex] && studyCardId(state.cards[state.cardIndex]) === cardId) renderCard();
  }

  function studyAnswerRevision(item) { return item && (item.answerRevision || item.revision) || "1"; }
  function studyTruthLabel(value) { return value ? "○ 合っている" : "× 間違っている"; }

  // ---- Past questions ---------------------------------------------------

  function bindQuizEvents() {
    $("quiz-subject").addEventListener("change", () => {
      refreshQuizTopicOptions();
      refreshQuizPool();
    });
    ["quiz-year", "quiz-topic", "quiz-format", "quiz-scope"].forEach((id) => {
      $(id).addEventListener("change", refreshQuizPool);
    });
    $("quiz-answer-form").addEventListener("submit", handleQuizSubmit);
    $("quiz-prev").addEventListener("click", () => moveQuiz(-1));
    $("quiz-next").addEventListener("click", () => moveQuiz(1));
    $("quiz-random").addEventListener("click", randomQuiz);
  }

  function setupQuiz() {
    const quizItems = state.questions.filter((q) => q.format !== "written");
    populateQuestionSubjectSelect($("quiz-subject"), quizItems);
    $("quiz-year").replaceChildren(make("option", { value: "all" }, "すべて"));
    populateSelect($("quiz-year"), uniqueSorted(quizItems.map((q) => q.exam.year), true), yearLabel);
    const loaded = new Set(quizItems.map((q) => q.id));
    state.pickedQuestionIds = state.pickedQuestionIds.filter((id) => loaded.has(id));
    if (state.pickedQuestionIds.length) {
      const option = $("quiz-scope").querySelector('option[value="picked"]');
      option.hidden = false;
      option.disabled = false;
      option.textContent = "本試験形式の練習セット（" + state.pickedQuestionIds.length + "問・渡された順）";
      $("quiz-scope").value = "picked";
      state.quizIndex = 0;
    }
    refreshQuizTopicOptions();
    refreshQuizPool();
  }

  function refreshQuizTopicOptions() {
    const previous = $("quiz-topic").value;
    const subject = $("quiz-subject").value;
    const genericLabels = new Set([
      ...state.subjects.map((item) => item.label),
      "多肢選択式",
      "記述式"
    ]);
    const topics = uniqueSorted(
      state.questions
        .filter((question) => question.format !== "written")
        .filter((question) => subject === "all" || questionSubjectId(question) === subject)
        .flatMap((question) => (question.labels || []).filter((label) => !genericLabels.has(label)))
    );
    $("quiz-topic").replaceChildren(make("option", { value: "all" }, "すべて"));
    populateSelect($("quiz-topic"), topics, identity);
    $("quiz-topic").value = topics.includes(previous) ? previous : "all";
  }

  function refreshQuizPool() {
    const subject = $("quiz-subject").value;
    const year = $("quiz-year").value;
    const topic = $("quiz-topic").value;
    const format = $("quiz-format").value;
    const scope = $("quiz-scope").value;
    // 練習セット（picked）は渡された順のまま出し、習得済みも外さない。
    const picked = scope === "picked";
    const byId = new Map(state.questions.map((q) => [q.id, q]));
    const base = picked ? state.pickedQuestionIds.map((id) => byId.get(id)).filter(Boolean) : state.questions;
    state.quizPool = base
      .filter((q) => q.format !== "written")
      .filter((q) => subject === "all" || questionSubjectId(q) === subject)
      .filter((q) => year === "all" || String(q.exam.year) === year)
      .filter((q) => topic === "all" || (q.labels || []).includes(topic))
      .filter((q) => format === "all" || q.format === format)
      .filter((q) => scope !== "review" || !isMastered(q.id));
    if (!picked) state.quizPool.sort((a, b) => b.exam.year - a.exam.year || a.exam.number - b.exam.number);
    state.quizIndex = clamp(state.quizIndex, 0, Math.max(0, state.quizPool.length - 1));
    $("quiz-pool-count").textContent = state.quizPool.length + "問";
    renderOverallAccuracy();
    renderQuiz();
  }

  function renderQuiz() {
    const question = state.quizPool[state.quizIndex];
    $("quiz-card").hidden = !question;
    $("quiz-empty").hidden = Boolean(question);
    if (!question) return;

    state.quizAnswered = false;
    state.startedAtByQuestion.set(question.id, performance.now());
    state.shownAtByQuestion.set(question.id, new Date().toISOString());
    $("quiz-result").hidden = true;
    $("quiz-save-status").textContent = "";
    $("quiz-check").disabled = false;
    $("quiz-answer-form").reset();
    $("quiz-position").textContent = (state.quizIndex + 1) + " / " + state.quizPool.length;
    $("quiz-title").textContent = question.title;
    renderBadges($("quiz-badges"), [...new Set([
      ...(question.labels || []),
      formatLabel(question.format),
      question.amended ? "改題" : null,
      isMastered(question.id) ? "習得済み" : null
    ].filter(Boolean))]);

    const content = question.content || {};
    const fullQuestion = content.question || content.passage || "";
    const instruction = content.instruction || "";
    const showInstruction = Boolean(instruction && !fullQuestion.includes(instruction));
    $("quiz-instruction").hidden = !showInstruction;
    $("quiz-instruction").textContent = showInstruction ? instruction : "";
    $("quiz-question").textContent = question.format === "multiple_blank" ? "" : fullQuestion;
    $("quiz-question").hidden = question.format === "multiple_blank";
    const globalSourceNote = question.format !== "multiple_blank" && content.sourceNote;
    $("quiz-source-note").hidden = !globalSourceNote;
    $("quiz-source-note").textContent = globalSourceNote || "";

    if (question.format === "multiple_blank") {
      renderBlankQuestion(question);
    } else {
      renderChoiceQuestion(question);
    }
    updateQuestionNav("quiz", state.quizIndex, state.quizPool.length);
  }

  function renderChoiceQuestion(question) {
    const area = $("quiz-answer-area");
    const content = question.content || {};
    const choices = content.choices || [];
    const hasTable = Array.isArray(content.choiceColumns) && content.choiceColumns.length && choices.some((c) => c.cells && c.cells.length);
    if (hasTable) {
      area.replaceChildren(buildChoiceTable(content.choiceColumns, choices));
      return;
    }
    const list = make("div", { className: "choice-list", role: "radiogroup", "aria-labelledby": "quiz-title" });
    choices.forEach((choice) => {
      const label = make("label", { className: "choice-option" });
      const input = make("input", { type: "radio", name: "quiz-option", value: String(choice.label) });
      label.append(input, make("span", { className: "choice-label" }, String(choice.label)), make("span", { className: "choice-text" }, choice.text));
      list.appendChild(label);
    });
    area.replaceChildren(list);
  }

  function buildChoiceTable(columns, choices) {
    const wrap = make("div", { className: "choice-table-wrap", role: "radiogroup", "aria-labelledby": "quiz-title" });
    const table = make("table", { className: "choice-table" });
    table.appendChild(make("caption", { className: "sr-only" }, "解答の選択肢"));
    const head = make("thead");
    const headRow = make("tr");
    headRow.appendChild(make("th", { scope: "col" }, "選択"));
    columns.forEach((column) => headRow.appendChild(make("th", { scope: "col" }, String(column))));
    head.appendChild(headRow);
    const body = make("tbody");
    choices.forEach((choice) => {
      const row = make("tr");
      const selectCell = make("td");
      const label = make("label", { className: "table-radio" });
      label.append(make("input", { type: "radio", name: "quiz-option", value: String(choice.label) }), make("span", {}, String(choice.label)));
      selectCell.appendChild(label);
      row.appendChild(selectCell);
      const byColumn = new Map((choice.cells || []).map((cell) => [String(cell.column), cell.text]));
      columns.forEach((column) => row.appendChild(make("td", {}, byColumn.get(String(column)) || "")));
      row.addEventListener("click", (event) => {
        if (event.target.tagName !== "INPUT") label.querySelector("input").checked = true;
      });
      body.appendChild(row);
    });
    table.append(head, body);
    wrap.appendChild(table);
    return wrap;
  }

  function renderBlankQuestion(question) {
    const content = question.content || {};
    const area = $("quiz-answer-area");
    const passage = make("p", { className: "blank-passage" }, content.passage || "");
    const sourceNote = content.sourceNote ? make("p", { className: "source-note blank-source-note" }, content.sourceNote) : null;
    const selects = make("div", { className: "blank-selects" });
    (content.blanks || []).forEach((blank) => {
      const label = make("label");
      label.appendChild(make("span", {}, "空欄［" + blank + "］"));
      const select = make("select", { name: "blank-" + blank, dataset: { blank: blank } });
      select.appendChild(make("option", { value: "" }, "選ぶ"));
      (content.wordBank || []).forEach((word) => select.appendChild(make("option", { value: String(word.number) }, word.number + ". " + word.text)));
      label.appendChild(select);
      selects.appendChild(label);
    });
    const bank = make("div", { className: "word-bank" });
    (content.wordBank || []).forEach((word) => bank.appendChild(make("span", {}, word.number + ". " + word.text)));
    area.replaceChildren(...[passage, sourceNote, selects, bank].filter(Boolean));
  }

  async function handleQuizSubmit(event) {
    event.preventDefault();
    if (state.quizAnswered || state.saving) return;
    const question = state.quizPool[state.quizIndex];
    const selected = readQuizAnswer(question);
    if (selected === null) {
      window.alert(question.format === "multiple_blank" ? "4つの空欄をすべて選んでください。" : "選択肢を1つ選んでください。");
      return;
    }
    const isCorrect = answersEqual(selected, answerValue(question.answer));
    state.quizAnswered = true;
    $("quiz-check").disabled = true;
    showQuizResult(question, selected, isCorrect);
    lockQuizAnswer(question, selected);
    await saveAttempt({
      questionId: question.id,
      format: question.format,
      selectedAnswer: selected,
      isCorrect: isCorrect,
      mode: $("quiz-scope").value,
      responseMs: elapsedMs(question.id),
      shownAt: state.shownAtByQuestion.get(question.id),
      questionPosition: state.quizIndex + 1
    }, $("quiz-save-status"));
    renderQuestionAccuracy(question.id);
    renderOverallAccuracy();
  }

  function readQuizAnswer(question) {
    if (question.format === "multiple_blank") {
      const result = {};
      const selects = Array.from($("quiz-answer-area").querySelectorAll("select[data-blank]"));
      if (!selects.length || selects.some((select) => !select.value)) return null;
      selects.forEach((select) => { result[select.dataset.blank] = Number(select.value); });
      return result;
    }
    const checked = document.querySelector('input[name="quiz-option"]:checked');
    return checked ? Number(checked.value) : null;
  }

  function showQuizResult(question, selected, isCorrect) {
    $("quiz-result").hidden = false;
    $("quiz-feedback").textContent = isCorrect ? "正解です" : "今回はちがいました";
    $("quiz-feedback").className = "feedback" + (isCorrect ? "" : " wrong");
    $("quiz-selected-answer").textContent = formatAnswer(selected, question);
    $("quiz-correct-answer").textContent = formatAnswer(answerValue(question.answer), question);
    $("quiz-answer-source").textContent = verificationLabel(state.checkById.get(question.id));
    renderQuizRelatedCards(question);
    renderQuestionAccuracy(question.id);
    renderOverallAccuracy();
    $("quiz-result").focus({ preventScroll: true });
  }

  // 答え合わせのあと、その問題を出典にした学習カードへ戻る入口を出す。
  // ⑤の肢（relatedQuestionEvidence の questionId）と出典（sourceRefs の年度・問番号）の両方から引く。
  function renderQuizRelatedCards(question) {
    const wrap = $("quiz-related-cards");
    const cards = cardsForQuestion(question);
    wrap.hidden = !cards.length;
    if (!cards.length) {
      wrap.replaceChildren();
      return;
    }
    const list = make("div", { className: "quiz-related-list" });
    cards.forEach((card) => {
      const button = make("button", { type: "button", className: "secondary-button" }, card.topic + "／" + card.subtopic);
      button.addEventListener("click", () => {
        activateTab("study");
        requestAnimationFrame(() => openRelatedStudyCard(studyCardId(card)));
      });
      list.appendChild(button);
    });
    wrap.replaceChildren(make("span", {}, "この問題を出典にした学習カード"), list);
  }

  function cardsForQuestion(question) {
    const year = question && question.exam && question.exam.year;
    const number = question && question.exam && question.exam.number;
    const found = new Map();
    state.studyDecks.forEach((card) => {
      const fromEvidence = (card.relatedPastQuestions || []).some((ref) => {
        const evidence = state.evidenceById.get(ref.choiceId);
        return evidence && evidence.questionId === question.id;
      });
      const fromSource = (card.sourceRefs || []).some((ref) => eraYearToYear(ref.eraYear) === year && Number(ref.questionNumber) === number);
      if (fromEvidence || fromSource) found.set(studyCardId(card), card);
    });
    return Array.from(found.values());
  }

  function eraYearToYear(value) {
    const match = /^(平成|令和)(\d+|元)年/.exec(String(value || ""));
    if (!match) return null;
    const n = match[2] === "元" ? 1 : Number(match[2]);
    return match[1] === "令和" ? 2018 + n : 1988 + n;
  }

  function moveQuiz(delta) {
    if (!state.quizPool.length) return;
    const current = state.quizPool[state.quizIndex];
    if (delta > 0 && $("quiz-scope").value === "review" && current && isMastered(current.id)) {
      refreshQuizPool();
      scrollToPanelCard($("quiz-card"));
      return;
    }
    state.quizIndex = (state.quizIndex + delta + state.quizPool.length) % state.quizPool.length;
    renderQuiz();
    scrollToPanelCard($("quiz-card"));
  }

  function randomQuiz() {
    if ($("quiz-scope").value === "review") refreshQuizPool();
    if (state.quizPool.length < 2) return;
    let next = state.quizIndex;
    while (next === state.quizIndex) next = Math.floor(Math.random() * state.quizPool.length);
    state.quizIndex = next;
    renderQuiz();
    scrollToPanelCard($("quiz-card"));
  }

  function lockQuizAnswer(question, selected) {
    const correct = answerValue(question.answer);
    $("quiz-answer-area").querySelectorAll("input, select").forEach((control) => { control.disabled = true; });
    if (question.format === "multiple_blank") return;
    $("quiz-answer-area").querySelectorAll('input[name="quiz-option"]').forEach((input) => {
      const container = input.closest("label.choice-option") || input.closest("tr");
      if (!container) return;
      const value = Number(input.value);
      container.classList.toggle("correct-choice", value === Number(correct));
      container.classList.toggle("selected-wrong", input.checked && value !== Number(correct));
    });
  }

  // ---- Written questions ------------------------------------------------

  function bindWrittenEvents() {
    $("written-subject").addEventListener("change", () => {
      saveCurrentWrittenDraft();
      refreshWrittenOptions();
    });
    $("written-year").addEventListener("change", () => {
      saveCurrentWrittenDraft();
      state.writtenIndex = state.writtenItems.findIndex((q) => q.id === $("written-year").value);
      renderWritten();
    });
    $("written-answer").addEventListener("input", updateWrittenCount);
    $("written-reveal").addEventListener("click", revealWrittenAnswer);
    $("written-prev").addEventListener("click", () => moveWritten(-1));
    $("written-next").addEventListener("click", () => moveWritten(1));
    document.querySelectorAll("[data-written-grade]").forEach((button) => {
      button.addEventListener("click", () => gradeWritten(button.dataset.writtenGrade === "true"));
    });
  }

  function setupWritten() {
    state.writtenAllItems = state.questions
      .filter((q) => q.format === "written")
      .sort((a, b) => b.exam.year - a.exam.year || a.exam.number - b.exam.number);
    populateQuestionSubjectSelect($("written-subject"), state.writtenAllItems);
    refreshWrittenOptions();
  }

  function refreshWrittenOptions() {
    const subject = $("written-subject").value;
    const current = state.writtenItems[state.writtenIndex];
    state.writtenItems = state.writtenAllItems.filter(
      (question) => subject === "all" || questionSubjectId(question) === subject
    );
    state.writtenIndex = current
      ? Math.max(0, state.writtenItems.findIndex((question) => question.id === current.id))
      : 0;
    $("written-year").replaceChildren(...state.writtenItems.map((question) =>
      make(
        "option",
        { value: question.id },
        question.exam.era + "・問" + question.exam.number + "・" + subjectLabel(questionSubjectId(question))
      )
    ));
    renderWritten();
  }

  function renderWritten() {
    const question = state.writtenItems[state.writtenIndex];
    $("written-card").hidden = !question;
    if (!question) {
      $("written-position").textContent = "0 / 0";
      return;
    }
    const content = question.content || {};
    state.startedAtByQuestion.set(question.id, performance.now());
    state.shownAtByQuestion.set(question.id, new Date().toISOString());
    $("written-year").value = question.id;
    $("written-position").textContent = (state.writtenIndex + 1) + " / " + state.writtenItems.length;
    $("written-title").textContent = question.title + "・記述式";
    $("written-question").textContent = content.question || "";
    $("written-reference-wrap").hidden = !content.referenceText;
    $("written-reference").textContent = content.referenceText || "";
    $("written-limit").textContent = (content.characterLimit || 40) + "字程度";
    $("written-answer").value = state.writtenDrafts.get(question.id) || "";
    $("written-model").hidden = true;
    $("written-save-status").textContent = "";
    $("written-reveal").disabled = false;
    renderBadges($("written-badges"), [question.exam.era, "問" + question.exam.number, ...(question.labels || [])]);
    setSafeHref($("written-source-link"), question.source && question.source.url);
    updateWrittenCount();
    renderWrittenAccuracy(question.id);
    updateQuestionNav("written", state.writtenIndex, state.writtenItems.length);
  }

  function updateWrittenCount() {
    const count = Array.from($("written-answer").value).length;
    const question = state.writtenItems[state.writtenIndex];
    const limit = question && question.content && question.content.characterLimit || 40;
    $("written-count").textContent = count + "字";
    $("written-count").classList.toggle("over", count > limit + 10);
    if (question) state.writtenDrafts.set(question.id, $("written-answer").value);
  }

  function revealWrittenAnswer() {
    const question = state.writtenItems[state.writtenIndex];
    const check = state.checkById.get(question.id) || {};
    const provider = question.content && question.content.modelAnswer || answerValue(question.answer);
    const official = check.officialAnswer;
    $("written-model").hidden = false;
    $("written-official-wrap").hidden = !official;
    $("written-official").textContent = displayValue(official);
    $("written-provider-wrap").hidden = !provider;
    $("written-provider").textContent = formatModelAnswer(provider);
    $("written-check-note").textContent = verificationLabel(check);
    $("written-reveal").disabled = true;
    renderWrittenAccuracy(question.id);
    $("written-model").focus({ preventScroll: true });
    $("written-model").scrollIntoView({ behavior: motionBehavior(), block: "nearest" });
  }

  async function gradeWritten(isCorrect) {
    if (state.saving) return;
    const question = state.writtenItems[state.writtenIndex];
    const status = $("written-save-status");
    if (!$("written-answer").value.trim()) {
      status.className = "save-status error";
      status.textContent = "回答履歴に残すには、先に自分の答案を入力してください。";
      return;
    }
    const saved = await saveAttempt({
      questionId: question.id,
      format: "written",
      answerText: $("written-answer").value,
      isCorrect: isCorrect,
      mode: "self_grade",
      responseMs: elapsedMs(question.id),
      shownAt: state.shownAtByQuestion.get(question.id),
      questionPosition: state.writtenIndex + 1
    }, status);
    if (saved) {
      status.textContent = isCorrect ? "「だいたい書けた」としてサーバーに保存しました。" : "「もう一度やる」としてサーバーに保存しました。";
      renderWrittenAccuracy(question.id);
    }
  }

  function moveWritten(delta) {
    saveCurrentWrittenDraft();
    state.writtenIndex = (state.writtenIndex + delta + state.writtenItems.length) % state.writtenItems.length;
    renderWritten();
    scrollToPanelCard($("written-card"));
  }

  function saveCurrentWrittenDraft() {
    const current = state.writtenItems[state.writtenIndex];
    if (current) state.writtenDrafts.set(current.id, $("written-answer").value);
  }

  // ---- Editorial cards --------------------------------------------------

  function bindCardEvents() {
    $("editorial-prev").addEventListener("click", () => moveCard(-1));
    $("editorial-next").addEventListener("click", () => moveCard(1));
  }

  function setupCards() {
    const selector = $("card-selector");
    selector.replaceChildren();
    state.cards.forEach((card, index) => {
      const button = make("button", { type: "button" }, card.subtopic || ("論点" + (index + 1)));
      button.addEventListener("click", () => { state.cardIndex = index; renderCard(); });
      selector.appendChild(button);
    });
    renderCard();
  }

  function renderCard() {
    const card = state.cards[state.cardIndex];
    $("editorial-card").hidden = !card;
    if (!card) return;
    const variants = card.variants || {};
    const explanations = card.explanations || {};
    const deep = explanations.deepDive || {};
    $("editorial-position").textContent = (state.cardIndex + 1) + " / " + state.cards.length;
    $("editorial-subtopic").textContent = card.subtopic || "";
    setCardIdLink("editorial", String(card.cardId || card.id || ""));
    renderSourceLinks($("editorial-source-links"), card);
    renderBadges($("editorial-badges"), [card.category, card.topic].filter(Boolean));
    setRichText($("editorial-a"), variants.a || "");
    setRichText($("editorial-b"), variants.b || "");
    setRichText($("editorial-b-casual"), variants.bCasual || "");
    $("editorial-b-style").textContent = "もうひとつの言い方 · " + (variants.bCasualStyle || "やわらかくほどく");
    setRichText($("editorial-c"), variants.c || "");
    $("editorial-correct").textContent = card.correct ? "○ 合っている" : "× 間違っている";
    setRichText($("editorial-correction"), card.correction || "");
    setRichText($("editorial-normal"), explanations.normal || "");
    setRichText($("editorial-background"), deep.background || "");
    setRichText($("editorial-trap"), deep.trap || "");
    setRichText($("editorial-example"), deep.example || "");
    setRichText($("editorial-common-sense"), explanations.commonSense || "");
    renderRelatedEvidence(card);
    renderEditorialCrossField(card);
    Array.from($("card-selector").children).forEach((button, index) => button.classList.toggle("active", index === state.cardIndex));
    updateQuestionNav("editorial", state.cardIndex, state.cards.length);
  }

  function renderRelatedEvidence(card) {
    const refs = card.relatedPastQuestions || [];
    $("editorial-related-count").textContent = refs.length + "件";
    const container = $("editorial-related");
    const nodes = refs.map((ref) => {
      const evidence = state.evidenceById.get(ref.choiceId) || {};
      const item = make("article", { className: "related-item" });
      const text = ref.statementText || ref.text || ref.questionText || evidence.statementText;
      const context = evidence.contextSummary || ref.contextSummary;
      if (context) item.appendChild(make("p", { className: "study-related-context" }, context));
      if (text) item.appendChild(make("p", {}, text));
      else item.appendChild(make("p", {}, "関連する過去問肢（本文データの関連付け待ち）"));
      const examYear = ref.examYear || evidence.examYear;
      const eraYear = ref.eraYear || evidence.eraYear;
      const questionNumber = ref.questionNumber || evidence.questionNumber;
      const choiceNumber = ref.choiceNumber || evidence.choiceNumber;
      const historicalTruth = ref.historicalTruth !== undefined ? ref.historicalTruth : evidence.historicalTruth;
      const meta = [eraYear || (examYear ? yearLabel(examYear) : null), questionNumber ? "問" + questionNumber : null, choiceNumber ? "肢" + choiceNumber : null, truthLabel(historicalTruth)].filter(Boolean).join(" · ");
      item.appendChild(make("small", {}, meta || relationLabel(ref.relation)));
      return item;
    });
    container.replaceChildren(...nodes);
  }

  function renderEditorialCrossField(card) {
    const comparisons = Array.isArray(card.crossFieldComparisons) ? card.crossFieldComparisons : [];
    $("editorial-cross-field-section").hidden = !comparisons.length;
    $("editorial-cross-field-count").textContent = comparisons.length ? comparisons.length + "件" : "";
    const nodes = comparisons.map((comparison) => {
      const item = make("article", { className: "related-item cross-field-item" });
      item.appendChild(make("strong", {}, comparison.title));
      item.appendChild(make("p", {}, comparison.explanation));
      item.appendChild(make("small", {}, [comparison.comparedCategory, comparison.comparedTopic, comparison.memoryCue ? "見分け方：" + comparison.memoryCue : null].filter(Boolean).join(" · ")));
      return item;
    });
    $("editorial-cross-field").replaceChildren(...nodes);
  }

  function moveCard(delta) {
    state.cardIndex = (state.cardIndex + delta + state.cards.length) % state.cards.length;
    renderCard();
    scrollToPanelCard($("editorial-card"));
  }

  // ---- Claude review ----------------------------------------------------

  function bindClaudeEvents() {
    $("claude-search").addEventListener("input", refreshClaudeList);
  }

  function setupClaude() {
    renderClaudeRuns();
    refreshClaudeList();
  }

  function renderClaudeRuns() {
    const nodes = state.claudeRuns.map((run) => {
      const status = run.status || "unknown";
      const card = make("article", { className: "run-card" + (status === "rate_limited" ? " rate-limited" : "") });
      card.appendChild(make("strong", {}, runStatusLabel(status) + " · " + (run.itemCount || 0) + "件"));
      const models = Array.isArray(run.models) && run.models.length ? run.models.join(" + ") : (run.model || run.modelActual || run.modelRequested || "Claude Fable");
      card.appendChild(make("span", {}, [models, dateTimeLabel(run.finishedAt || run.recordedAt)].filter(Boolean).join(" / ")));
      if (status === "rate_limited") card.appendChild(make("small", {}, "レート制限で停止。結果データには含めていません。"));
      else if (status !== "completed") card.appendChild(make("small", {}, "この実行から監査結果は採用していません。"));
      return card;
    });
    $("claude-runs").replaceChildren(...nodes);
  }

  function refreshClaudeList() {
    const query = normalizeText($("claude-search").value);
    state.claudeFiltered = state.claudeReviews.filter((review) => {
      if (!query) return true;
      const context = getCandidateContext(review.candidateId);
      return normalizeText([review.candidateId, context.title, context.statement, ...(context.labels || []), ...(review.relationNotes || [])].join(" ")).includes(query);
    });
    state.claudeIndex = clamp(state.claudeIndex, 0, Math.max(0, state.claudeFiltered.length - 1));
    const nodes = state.claudeFiltered.map((review, index) => {
      const context = getCandidateContext(review.candidateId);
      const button = make("button", { type: "button", className: "record-button" + (index === state.claudeIndex ? " active" : "") });
      button.append(make("strong", {}, context.title || review.candidateId), make("small", {}, context.statement || "肢文を参照できません"));
      button.addEventListener("click", () => { state.claudeIndex = index; renderClaudeDetail(); });
      return button;
    });
    $("claude-list").replaceChildren(...nodes);
    renderClaudeDetail();
  }

  function renderClaudeDetail() {
    const review = state.claudeFiltered[state.claudeIndex];
    $("claude-detail").hidden = !review;
    if (!review) return;
    const context = getCandidateContext(review.candidateId);
    $("claude-position").textContent = (state.claudeIndex + 1) + " / " + state.claudeFiltered.length;
    $("claude-title").textContent = context.title || review.candidateId;
    $("claude-statement").textContent = context.statement || "元の肢文を参照できません。";
    renderBadges($("claude-badges"), ["7/18時点：" + statusLabel(review.currentLawStatus), "AI一次確認", context.officialStatus].filter(Boolean));
    $("claude-historical").textContent = (truthLabel(context.historicalTruth) || "判定を取得できません") + (context.officialStatus ? "（" + context.officialStatus + "）" : "");
    $("claude-current").textContent = (truthLabel(review.currentTruth) || statusLabel(review.currentLawStatus)) + "（2026年7月18日時点・AI一次確認）";
    renderTextList($("claude-notes"), review.relationNotes || [], "確認メモはありません。");
    renderTextList($("claude-risks"), review.risks || [], "Claudeが挙げた注意点はありません。");
    const citations = (review.citationCandidates || []).map((citation) => {
      const node = make("article", { className: "citation" });
      const label = [citation.title, citation.locator].filter(Boolean).join(" · ");
      if (safeUrl(citation.url)) node.appendChild(make("a", { href: citation.url, target: "_blank", rel: "noopener noreferrer" }, label || "一次資料"));
      else node.appendChild(make("strong", {}, label || "一次資料候補"));
      if (citation.relevance) node.appendChild(make("p", {}, citation.relevance));
      return node;
    });
    $("claude-citations").replaceChildren(...citations.length ? citations : [make("p", {}, "参照候補はありません。")]);
    Array.from($("claude-list").children).forEach((button, index) => button.classList.toggle("active", index === state.claudeIndex));
  }

  function getCandidateContext(candidateId) {
    const match = /^(.*):choice:([^:]+)$/.exec(candidateId || "");
    if (!match) return {};
    const question = state.questionById.get(match[1]);
    if (!question) return {};
    const choice = ((question.content && question.content.choices) || []).find((item) => String(item.label) === String(match[2]));
    const answer = Number(answerValue(question.answer));
    const label = Number(match[2]);
    let historicalTruth = null;
    if (question.task && question.task.kind === "select_true") historicalTruth = label === answer;
    if (question.task && question.task.kind === "select_false") historicalTruth = label !== answer;
    const check = state.checkById.get(question.id);
    return {
      title: question.title + "・肢" + match[2],
      statement: choice && choice.text,
      labels: question.labels,
      historicalTruth,
      officialStatus: check && ["exact", "match-after-normalization", "mismatch"].includes(check.status)
        ? "公式照合済み"
        : "公式未照合"
    };
  }

  // ---- Similarity curation ---------------------------------------------

  function bindSimilarityEvents() {
    $("similarity-scope").addEventListener("change", refreshSimilarityQueue);
    $("similarity-show-deferred").addEventListener("click", () => {
      $("similarity-scope").value = "deferred";
      refreshSimilarityQueue();
    });
    $("similarity-related-open").addEventListener("click", () => {
      const willOpen = $("similarity-relations").hidden;
      $("similarity-relations").hidden = !willOpen;
      $("similarity-related-open").setAttribute("aria-expanded", String(willOpen));
    });
    document.querySelectorAll("[data-decision]").forEach((button) => button.addEventListener("click", () => saveSimilarity(button.dataset.decision, null)));
    document.querySelectorAll("[data-relation]").forEach((button) => button.addEventListener("click", () => saveSimilarity("related", button.dataset.relation)));
    $("similarity-prev").addEventListener("click", () => moveSimilarity(-1));
    $("similarity-next").addEventListener("click", nextUndecidedSimilarity);
  }

  function setupSimilarity() {
    state.similarityPairs.sort((a, b) => tierRank(a.tier) - tierRank(b.tier) || (b.reviewScore || b.score || 0) - (a.reviewScore || a.score || 0));
    refreshSimilarityQueue();
  }

  function refreshSimilarityQueue() {
    const scope = $("similarity-scope").value;
    state.similarityQueue = state.similarityPairs.filter((pair) => {
      const saved = state.decisions.get(pair.id);
      if (scope === "all") return true;
      if (scope === "deferred") return saved && saved.decision === "defer";
      return !saved;
    });
    state.similarityIndex = clamp(state.similarityIndex, 0, Math.max(0, state.similarityQueue.length - 1));
    renderSimilarity();
    updateSimilaritySummary();
  }

  function renderSimilarity() {
    const pair = state.similarityQueue[state.similarityIndex];
    $("similarity-card").hidden = !pair;
    $("similarity-empty").hidden = Boolean(pair);
    if (!pair) {
      const scope = $("similarity-scope").value;
      const deferred = Array.from(state.decisions.values()).filter((item) => item.decision === "defer").length;
      const unreviewed = state.similarityPairs.filter((item) => !state.decisions.has(item.id)).length;
      $("similarity-empty-title").textContent = scope === "deferred" && unreviewed
        ? "AIが候補を仕分け中です"
        : scope === "deferred" ? "保留中の候補はありません" : scope === "all" ? "類似候補がありません" : "未確認の候補はすべて仕分けました";
      $("similarity-empty-copy").textContent = scope === "deferred" && unreviewed
        ? "残り" + unreviewed + "組をAI側で確認しています。判断が必要な候補だけ、ここに表示されます。"
        : deferred ? "保留が" + deferred + "組あります。あとでまとめて見直せます。" : "表示範囲を「すべて」にすると、判定を見直せます。";
      $("similarity-show-deferred").hidden = scope === "deferred" || deferred === 0;
      return;
    }
    const decision = state.decisions.get(pair.id);
    $("similarity-position").textContent = (state.similarityIndex + 1) + " / " + state.similarityQueue.length;
    renderBadges($("similarity-badges"), [pair.tier === "strict" ? "類似度が高い" : "広めに抽出", ...(pair.commonLabels || [])]);
    $("similarity-left-meta").textContent = pastItemMeta(pair.left);
    $("similarity-right-meta").textContent = pastItemMeta(pair.right);
    $("similarity-left").textContent = pair.left.statementText || "";
    $("similarity-right").textContent = pair.right.statementText || "";
    $("similarity-left-truth").textContent = similarityTruthText(pair.left);
    $("similarity-right-truth").textContent = similarityTruthText(pair.right);
    $("similarity-reason").textContent = pair.reasonSummary || "文章の重なりなどから自動抽出されました。";
    $("similarity-score").textContent = "自動抽出スコア：" + percentage(pair.reviewScore || pair.score);
    $("similarity-current-decision").hidden = !decision;
    $("similarity-current-decision").textContent = decision
      ? "現在の判定：" + decisionLabel(decision.decision, decision.relationType)
        + "（ここで選び直すと更新されます）"
        + (decision.note ? "\n判定メモ：" + decision.note : "")
      : "";
    $("similarity-relations").hidden = true;
    $("similarity-related-open").setAttribute("aria-expanded", "false");
    $("similarity-save-status").textContent = "";
    updateQuestionNav("similarity", state.similarityIndex, state.similarityQueue.length);
  }

  async function saveSimilarity(decision, relationType) {
    if (state.saving) return;
    const pair = state.similarityQueue[state.similarityIndex];
    if (!pair) return;
    if (decision === "merge" && pair.left.inferredTruth !== pair.right.inferredTruth) {
      const proceed = window.confirm("2つは出題時の○×が異なります。本当に「同じ論点グループにまとめる」で保存しますか？");
      if (!proceed) return;
    }
    const status = $("similarity-save-status");
    setSaving(true, status, "保存しています…");
    const previous = state.decisions.get(pair.id);
    const payload = {
      decisionId: "pair-" + uuid(),
      pairId: pair.id,
      pairContentDigest: pair.pairContentDigest,
      decision,
      relationType: relationType || null,
      decidedAt: new Date().toISOString(),
      supersedes: previous && (previous.decisionId || previous.eventId || previous.event_id) || null
    };
    try {
      const response = await postJson(API + "/similarity-decisions", payload);
      const saved = response.decision || response.latestDecision || Object.assign({}, payload, { saved: true });
      state.decisions.set(pair.id, saved);
      status.className = "save-status";
      status.textContent = "保存しました：" + decisionLabel(decision, relationType);
      updateSimilaritySummary();
      await new Promise((resolve) => window.setTimeout(resolve, 450));
      refreshSimilarityQueue();
    } catch (error) {
      status.className = "save-status error";
      status.textContent = "保存できませんでした。通信を確認してもう一度押してください。";
      console.error(error);
    } finally {
      setSaving(false);
    }
  }

  function moveSimilarity(delta) {
    if (state.saving || !state.similarityQueue.length) return;
    state.similarityIndex = (state.similarityIndex + delta + state.similarityQueue.length) % state.similarityQueue.length;
    renderSimilarity();
    scrollToPanelCard($("similarity-card"));
  }

  function nextUndecidedSimilarity() { moveSimilarity(1); }

  function updateSimilaritySummary() {
    const review = state.overview.similarityReview || {};
    const catalog = state.overview.catalog || {};
    const byDecision = review.byDecision || {};
    const completed = state.similarityLoaded
      ? Array.from(state.decisions.values()).filter((item) => item.decision && item.decision !== "defer").length
      : safeCount(byDecision.merge) + safeCount(byDecision.related) + safeCount(byDecision.reject);
    const deferred = state.similarityLoaded
      ? Array.from(state.decisions.values()).filter((item) => item.decision === "defer").length
      : safeCount(byDecision.defer);
    const total = state.similarityLoaded
      ? state.similarityPairs.length
      : safeCount(review.total || catalog.similarityPairs);
    $("summary-similarity-note").textContent = completed + "組確認 / 保留" + deferred + "組";
    $("similarity-reviewed").textContent = completed + " / " + total;
    $("similarity-progress-bar").style.width = (total ? completed / total * 100 : 0) + "%";
    $("similarity-progress-track").setAttribute("aria-valuenow", String(completed));
    $("similarity-progress-track").setAttribute("aria-valuemax", String(total));
    if ($("pipeline-similarity-status")) {
      $("pipeline-similarity-status").textContent = completed + deferred === total
        ? "AI整理完了（本人確認 " + deferred + "組）"
        : "AI判定を反映中（残り " + Math.max(0, total - completed - deferred) + "組）";
    }
  }

  // ---- Progress ---------------------------------------------------------

  async function saveAttempt(attempt, statusElement) {
    setSaving(true, statusElement, "回答をサーバーに保存しています…");
    const payload = Object.assign({
      eventId: "attempt-" + uuid(),
      sessionId: state.sessionId,
      answeredAt: new Date().toISOString(),
      appVersion: APP_VERSION
    }, attempt);
    const queued = queuePendingAttempt(payload);
    try {
      const response = await postJson(API + "/attempts", payload);
      removePendingAttempt(payload.eventId);
      if (response.progress || response.statistics || response.overall || response.byQuestion) {
        state.progress = normalizeProgress(response.progress || response.statistics || response);
      } else {
        applyOptimisticProgress(attempt.questionId, attempt.isCorrect);
      }
      if (statusElement) {
        statusElement.className = statusElement.className.replace(/\berror\b/g, "").trim();
        statusElement.textContent = "回答履歴をサーバーに保存しました。";
      }
      return true;
    } catch (error) {
      if (statusElement) {
        statusElement.classList.add("error");
        statusElement.textContent = queued
          ? "答えは表示しました。履歴は一時保存し、通信が戻ったときに自動送信します。"
          : "答えは表示しましたが、回答履歴を保存できませんでした。";
      }
      console.error(error);
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function postJson(url, payload) {
    return fetchJson(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Gyousei-Client": "web-v1" },
      body: JSON.stringify(payload)
    });
  }

  function loadPendingAttempts() {
    try {
      const parsed = JSON.parse(localStorage.getItem(PENDING_ATTEMPTS_KEY) || "[]");
      // 古い保留を黙って捨てない（容量超過は persistPendingAttempts の try/catch が拾う）。
      return Array.isArray(parsed) ? parsed.filter((item) => item && typeof item.eventId === "string") : [];
    } catch (_) {
      return [];
    }
  }

  function persistPendingAttempts() {
    try {
      localStorage.setItem(PENDING_ATTEMPTS_KEY, JSON.stringify(state.pendingAttempts));
      return true;
    } catch (error) {
      console.warn("保留中の回答履歴を端末に保存できませんでした（容量超過の可能性）", error);
      return false;
    }
  }

  function queuePendingAttempt(payload) {
    state.pendingAttempts = state.pendingAttempts.filter((item) => item.eventId !== payload.eventId);
    state.pendingAttempts.push(payload);
    return persistPendingAttempts();
  }

  function removePendingAttempt(eventId) {
    state.pendingAttempts = state.pendingAttempts.filter((item) => item.eventId !== eventId);
    persistPendingAttempts();
  }

  async function syncPendingAttempts() {
    if (!state.pendingAttempts.length || !navigator.onLine) return;
    for (const payload of [...state.pendingAttempts]) {
      try {
        const response = await postJson(API + "/attempts", payload);
        removePendingAttempt(payload.eventId);
        if (response.overall || response.byQuestion) state.progress = normalizeProgress(response);
      } catch (error) {
        // 送っても二度と通らない4xx（408・429を除く）は、その1件だけ隔離して先へ進む。
        // 通信断・5xx・タイムアウトは、学習カード側と同じく次回に再送する。
        if (isPermanentCardAttemptError(error)) {
          if (quarantinePendingAttempt(payload, "API " + error.status)) {
            console.warn("送れない回答履歴を端末内の要確認データへ移しました（隔離 " + countPendingFailedAttempts() + "件）", error);
          } else {
            console.warn("送れない回答履歴を隔離できなかったため、保留のまま残します", error);
          }
          continue;
        }
        console.warn("保留中の回答履歴は次回再送します", error);
        break;
      }
    }
  }

  function quarantinePendingAttempt(payload, reason) {
    try {
      localStorage.setItem(PENDING_FAILED_PREFIX + payload.eventId, JSON.stringify({
        failedAt: new Date().toISOString(), reason, attempt: payload
      }));
    } catch (_) {
      return false;
    }
    removePendingAttempt(payload.eventId);
    return true;
  }

  function countPendingFailedAttempts() {
    try {
      let count = 0;
      for (let index = 0; index < localStorage.length; index += 1) {
        const key = localStorage.key(index);
        if (key && key.startsWith(PENDING_FAILED_PREFIX)) count += 1;
      }
      return count;
    } catch (_) { return 0; }
  }

  function normalizeProgress(raw) {
    const overallRaw = raw.overall || raw.total || {};
    const byQuestionRaw = raw.byQuestion || raw.questions || {};
    const byQuestion = {};
    if (Array.isArray(byQuestionRaw)) {
      byQuestionRaw.forEach((item) => { if (item.questionId) byQuestion[item.questionId] = cleanProgressItem(item); });
    } else if (byQuestionRaw && typeof byQuestionRaw === "object") {
      Object.entries(byQuestionRaw).forEach(([id, item]) => { byQuestion[id] = cleanProgressItem(item || {}); });
    }
    return { overall: cleanProgressItem(overallRaw), byQuestion };
  }

  function cleanProgressItem(item) {
    const correct = safeCount(item.correct);
    const incorrect = safeCount(item.incorrect);
    const attempts = safeCount(item.attempts || item.total) || correct + incorrect;
    const graded = correct + incorrect;
    return { attempts, correct, incorrect, accuracy: graded ? correct / graded : null, lastAnsweredAt: item.lastAnsweredAt || null };
  }

  function emptyProgress() { return { overall: cleanProgressItem({}), byQuestion: {} }; }

  function applyOptimisticProgress(questionId, isCorrect) {
    if (typeof isCorrect !== "boolean") return;
    const item = state.progress.byQuestion[questionId] || cleanProgressItem({});
    item.attempts += 1;
    item.correct += isCorrect ? 1 : 0;
    item.incorrect += isCorrect ? 0 : 1;
    item.accuracy = item.correct / (item.correct + item.incorrect);
    state.progress.byQuestion[questionId] = item;
    const overall = state.progress.overall;
    overall.attempts += 1;
    overall.correct += isCorrect ? 1 : 0;
    overall.incorrect += isCorrect ? 0 : 1;
    overall.accuracy = overall.correct / (overall.correct + overall.incorrect);
  }

  function renderQuestionAccuracy(questionId) {
    const item = state.progress.byQuestion[questionId] || cleanProgressItem({});
    const graded = item.correct + item.incorrect;
    $("question-accuracy").textContent = graded ? percentage(item.correct / graded) : "—";
    $("question-accuracy-detail").textContent = graded ? "正解" + item.correct + "回 / 全" + graded + "回" : "まだ回答履歴がありません";
  }

  function renderOverallAccuracy() {
    const item = aggregateProgress((question) => question.format !== "written");
    const graded = item.correct + item.incorrect;
    const rate = graded ? percentage(item.correct / graded) : "—";
    $("overall-accuracy").textContent = rate;
    $("result-overall-accuracy").textContent = rate;
    $("result-overall-detail").textContent = graded ? "正解" + item.correct + "回 / 全" + graded + "回" : "まだ回答履歴がありません";
  }

  function renderWrittenAccuracy(questionId) {
    const item = state.progress.byQuestion[questionId] || cleanProgressItem({});
    const total = aggregateProgress((question) => question.format === "written");
    const graded = item.correct + item.incorrect;
    const totalGraded = total.correct + total.incorrect;
    $("written-question-accuracy").textContent = graded ? percentage(item.correct / graded) : "—";
    $("written-question-accuracy-detail").textContent = graded ? "書けた" + item.correct + "回 / 全" + graded + "回" : "自己評価はまだありません";
    $("written-overall-accuracy").textContent = totalGraded ? percentage(total.correct / totalGraded) : "—";
    $("written-overall-accuracy-detail").textContent = totalGraded ? "書けた" + total.correct + "回 / 全" + totalGraded + "回" : "自己評価はまだありません";
  }

  function aggregateProgress(predicate) {
    const result = { attempts: 0, correct: 0, incorrect: 0 };
    Object.entries(state.progress.byQuestion).forEach(([questionId, progress]) => {
      const question = state.questionById.get(questionId);
      if (!question || !predicate(question)) return;
      result.attempts += progress.attempts;
      result.correct += progress.correct;
      result.incorrect += progress.incorrect;
    });
    return result;
  }

  function isMastered(questionId) {
    const item = state.progress.byQuestion[questionId] || cleanProgressItem({});
    return item.correct - item.incorrect >= MASTERY_SCORE;
  }

  // ---- About ------------------------------------------------------------

  function renderAbout() {
    const summary = state.overview.summary || state.overview.bundleSummary || {};
    const catalog = state.overview.catalog || {};
    const status = $("data-status-list");
    const formatCounts = summary.questionFormatCounts || {};
    const questionCount = safeCount(catalog.questions);
    const reviewCount = safeCount(catalog.claudeReviews);
    const similarityCount = safeCount(catalog.similarityPairs);
    const cardCount = safeCount(catalog.explanationCards);
    const answerStatuses = summary.officialAnswerStatusCounts || {};
    const matchedAnswers =
      safeCount(answerStatuses.exact) + safeCount(answerStatuses["match-after-normalization"]);
    const rows = [
      ["本番掲載中の過去問", questionCount + "問（択一式" + safeCount(formatCounts.regular) + "・多肢選択式" + safeCount(formatCounts.multiple_blank) + "・記述式" + safeCount(formatCounts.written) + "）"],
      ["収録科目", state.subjects.map((subject) => subject.label).join("・") || "未設定"],
      ["取得検証", "抽出エラー0件・警告0件"],
      ["公式正答との照合", "一致" + matchedAnswers + "問・文言差" + safeCount(answerStatuses.mismatch) + "問・公式未照合" + (safeCount(answerStatuses.unavailable) + safeCount(answerStatuses.unsupported)) + "問"],
      ["Claude監査", reviewCount + "肢（2026年7月18日時点・AI一次確認）"],
      ["類似候補", similarityCount + "組（自動抽出。人の仕分け前を含む）"],
      ["学習用解説カード", cardCount + "論点"],
      ["生成時刻", dateTimeLabel(state.overview.generatedAt || (state.overview.bundle && state.overview.bundle.generatedAt) || summary.generatedAt) || "APIで管理"]
    ];
    const nodes = [];
    rows.forEach(([term, value]) => nodes.push(make("dt", {}, term), make("dd", {}, value)));
    status.replaceChildren(...nodes);
    if ($("pipeline-similarity-copy")) {
      $("pipeline-similarity-copy").textContent =
        similarityCount + "件をAI側で判定し、どうしても迷う候補だけを本人確認に残します。";
    }
    if ($("similarity-heading-copy")) {
      $("similarity-heading-copy").textContent =
        similarityCount + "件はAI側で先に仕分けます。この画面には、文脈だけでは判断しきれなかった少数の候補を残します。";
    }
    if ($("claude-coverage-count")) {
      $("claude-coverage-count").textContent =
        "現在の監査範囲：" + reviewCount + "肢 / 対象655肢";
    }
    renderDataInventory();
  }

  function renderDataInventory() {
    const inventory = state.dataInventory || {};
    const unavailable = $("inventory-unavailable");
    const content = $("inventory-content");
    if (!inventory.available) {
      content.hidden = true;
      unavailable.hidden = false;
      unavailable.textContent = inventory.message || "保存データの集計を表示できません。";
      $("pipeline-source-count").textContent = "保存データの集計を確認できません。";
      $("inventory-coverage-copy").textContent = "保存データと本番掲載データは別管理です。";
      return;
    }

    unavailable.hidden = true;
    content.hidden = false;
    const coverage = inventory.coverage || {};
    const scopes = Array.isArray(inventory.scopes) ? inventory.scopes : [];
    const allScope = scopes.find((scope) => scope.id === "all") || scopes[scopes.length - 1];
    const allTotals = allScope && allScope.totals || {};
    const yearCopy = coverage.firstExamYear + "〜" + coverage.lastExamYear + "年";
    $("inventory-coverage-copy").textContent =
      yearCopy + "の" + coverage.yearCount + "年分。全試験は年60問ですが、公開本文に含まれない問題などを除き、現在" +
      countLabel(coverage.storedQuestionUnits) + "問を保存しています。";
    $("pipeline-source-count").textContent =
      yearCopy + "の全分野" + countLabel(coverage.storedQuestionUnits) +
      "問を保存済み。本番画面に載せる教材は、小分けに検証してから追加します。";

    const scopeCards = scopes.map((scope) => {
      const totals = scope.totals || {};
      const article = make("article");
      article.append(
        make("span", {}, scope.label),
        make("strong", {}, countLabel(totals.questionUnits) + "問"),
        make("small", {}, "通常肢 " + countLabel(totals.regularChoiceCount) + " / ○×候補 " + countLabel(totals.safeOxChoiceCount))
      );
      return article;
    });
    $("inventory-scope-cards").replaceChildren(...scopeCards);

    const rows = (allScope && Array.isArray(allScope.subjects) ? allScope.subjects : []).map((subject) => {
      const row = make("tr");
      [
        subject.subjectLabel,
        countLabel(subject.questionUnits),
        countLabel(subject.regularChoiceCount),
        countLabel(subject.safeOxChoiceCount),
        countLabel(subject.multipleBlankQuestions) + "問 / " + countLabel(subject.blankSlotCount) + "空欄",
        countLabel(subject.writtenQuestions)
      ].forEach((value) => row.appendChild(make("td", {}, value)));
      return row;
    });
    $("inventory-subject-rows").replaceChildren(...rows);
    const totalRow = make("tr");
    [
      "全分野",
      countLabel(allTotals.questionUnits),
      countLabel(allTotals.regularChoiceCount),
      countLabel(allTotals.safeOxChoiceCount),
      countLabel(allTotals.multipleBlankQuestions) + "問 / " + countLabel(allTotals.blankSlotCount) + "空欄",
      countLabel(allTotals.writtenQuestions)
    ].forEach((value) => totalRow.appendChild(make("td", {}, value)));
    $("inventory-subject-total").replaceChildren(totalRow);

    const omissions = Array.isArray(coverage.omissions) ? coverage.omissions : [];
    const publicMissing = omissions.find((item) => item.kind === "publicTextUnavailable");
    const providerMissing = omissions.find((item) => item.kind === "providerIndexAbsent");
    const missingParts = [
      "理論上は60問×" + coverage.yearCount + "年＝" + countLabel(coverage.expectedQuestionUnits) + "問です。"
    ];
    if (publicMissing) {
      missingParts.push("問58〜60の本文が" + countLabel(publicMissing.questionUnits) + "問分、著作権上の理由で公開データにありません。");
    }
    if (providerMissing) {
      missingParts.push(providerMissing.examYear + "年問" + providerMissing.questionNumber + "が取得元一覧にないため、さらに1問少なくなっています。");
    }
    $("inventory-missing-note").textContent = missingParts.join(" ");
  }

  // ---- Helpers ----------------------------------------------------------

  function questionSubjectId(question) {
    if (question && typeof question.subjectId === "string" && question.subjectId) return question.subjectId;
    const labels = question && Array.isArray(question.labels) ? question.labels : [];
    const subject = state.subjects.find((item) => item && labels.includes(item.label));
    return subject ? subject.id : "";
  }

  function subjectLabel(subjectId) {
    const subject = state.subjects.find((item) => item && item.id === subjectId);
    return subject ? subject.label : subjectId;
  }

  function populateQuestionSubjectSelect(select, questions) {
    const subjectIds = uniqueSorted(questions.map(questionSubjectId));
    select.replaceChildren(make("option", { value: "all" }, "すべて"));
    subjectIds.forEach((subjectId) => {
      select.appendChild(make("option", { value: subjectId }, subjectLabel(subjectId)));
    });
  }

  function populateSelect(select, values, formatter) {
    values.forEach((value) => select.appendChild(make("option", { value: String(value) }, formatter(value))));
  }

  function uniqueSorted(values, numericDescending) {
    const unique = [...new Set(values.filter((value) => value !== null && value !== undefined && value !== ""))];
    return unique.sort(numericDescending ? (a, b) => Number(b) - Number(a) : (a, b) => String(a).localeCompare(String(b), "ja"));
  }

  function make(tag, attributes, text) {
    const node = document.createElement(tag);
    Object.entries(attributes || {}).forEach(([key, value]) => {
      if (key === "className") node.className = value;
      else if (key === "dataset") Object.entries(value).forEach(([dataKey, dataValue]) => { node.dataset[dataKey] = dataValue; });
      else if (key in node) node[key] = value;
      else node.setAttribute(key, value);
    });
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  // ---- 表示用の文字装飾 ---------------------------------------------------
  // カード本文に書いた軽量記法を要素へ変換する。HTMLは解釈せず、記法で囲んだ
  // 部分だけを装飾要素にするので、データ側にタグを書く必要はない。
  const MARKUP_PATTERN = /(\*\*[^*\n]+\*\*|__[^_\n]+__|==[^=\n]+==|!![^!\n]+!!|%%[^%\n]+%%|@@[^@\n]+@@)/g;
  const MARKUP_TAGS = {
    "**": { tag: "strong", className: "mk-strong" },
    "__": { tag: "span", className: "mk-underline" },
    "==": { tag: "mark", className: "mk-mark" },
    "!!": { tag: "span", className: "mk-warn" },
    "%%": { tag: "span", className: "mk-key" },
    "@@": { tag: "span", className: "mk-quiet" }
  };

  function richTextNodes(text) {
    const source = String(text === undefined || text === null ? "" : text);
    if (!source) return [];
    const nodes = [];
    let lastIndex = 0;
    let match;
    MARKUP_PATTERN.lastIndex = 0;
    while ((match = MARKUP_PATTERN.exec(source)) !== null) {
      if (match.index > lastIndex) nodes.push(...pastExamNodes(source.slice(lastIndex, match.index)));
      const token = match[0];
      const rule = MARKUP_TAGS[token.slice(0, 2)];
      const element = make(rule.tag, { className: rule.className });
      element.replaceChildren(...pastExamNodes(token.slice(2, -2)));
      nodes.push(element);
      lastIndex = match.index + token.length;
    }
    if (lastIndex < source.length) nodes.push(...pastExamNodes(source.slice(lastIndex)));
    return nodes;
  }

  function setRichText(node, text) {
    if (!node) return;
    node.replaceChildren(...richTextNodes(text));
  }

  // 検索は装飾を挟まない素の文章に対して行う
  function stripMarkup(text) {
    let previous = null;
    let current = String(text === undefined || text === null ? "" : text);
    while (previous !== current) {
      previous = current;
      current = current.replace(MARKUP_PATTERN, (token) => token.slice(2, -2));
    }
    return current;
  }

  // ⑤の肢は原文を書き換えられないので、カード側の強調語リストで表示だけ目立たせる
  // ⑤の肢の文に、カードと同じ「色の意味」の色（assets/text-marks.js の規則）を付け、
  // ×の肢は誤っている箇所の背景を赤くする（assets/related-spots.json。2026-11-09に利用者が依頼）。
  // 色の付かない部分には、従来どおりカードの evidenceHighlights の印を付ける。
  function relatedStatementNodes(text, spot, terms) {
    const source = String(text === undefined || text === null ? "" : text);
    const decorate = (part) => {
      if (!part) return [];
      // 根拠の語（evidenceHighlights）は「色の意味」の用語（太字）で出す。黄色の箱は結論の黄と紛れるため。
      if (!window.TextMarks) return highlightNodes(part, terms, "strong");
      return TextMarks.segments(part).flatMap((seg) => {
        if (!seg.kind) return highlightNodes(seg.text, terms, "strong");
        return [makeMarkNode(seg)];
      });
    };
    const at = spot ? source.indexOf(spot) : -1;
    if (at < 0) return decorate(source);
    const mark = make("span", { className: "study-broken-spot", title: "この肢の誤っている箇所" });
    mark.append(...decorate(spot));
    return decorate(source.slice(0, at)).concat(mark, decorate(source.slice(at + spot.length)));
  }

  function makeMarkNode(seg) {
    const tags = { strong: ["strong", "mk-strong"], underline: ["span", "mk-underline"], mark: ["mark", "mk-mark"], warn: ["span", "mk-warn"], key: ["span", "mk-key"], quiet: ["span", "mk-quiet"] };
    const [tag, className] = tags[seg.kind] || ["span", ""];
    return make(tag, { className }, seg.text);
  }

  function highlightNodes(text, terms, style) {
    const source = String(text === undefined || text === null ? "" : text);
    const words = (Array.isArray(terms) ? terms : []).map((term) => String(term || "")).filter((term) => term.length > 1);
    if (!source || !words.length) return [document.createTextNode(source)];
    const nodes = [];
    let rest = source;
    let guard = 0;
    while (rest && guard < 400) {
      guard += 1;
      let hitIndex = -1;
      let hitWord = "";
      words.forEach((word) => {
        const index = rest.indexOf(word);
        if (index < 0) return;
        if (hitIndex < 0 || index < hitIndex || (index === hitIndex && word.length > hitWord.length)) {
          hitIndex = index;
          hitWord = word;
        }
      });
      if (hitIndex < 0) break;
      if (hitIndex > 0) nodes.push(document.createTextNode(rest.slice(0, hitIndex)));
      nodes.push(style === "strong" ? make("strong", { className: "mk-strong" }, hitWord) : make("mark", { className: "mk-evidence" }, hitWord));
      rest = rest.slice(hitIndex + hitWord.length);
    }
    if (rest) nodes.push(document.createTextNode(rest));
    return nodes;
  }

  function renderBadges(container, labels) {
    const unique = [...new Set(labels.filter(Boolean))];
    container.replaceChildren(...unique.map((label, index) => make("span", { className: "badge" + (index === 0 ? "" : index === 1 ? " blue" : " gray") }, label)));
  }

  function renderTextList(container, values, emptyText) {
    const items = values.length ? values : [emptyText];
    container.replaceChildren(...items.map((value) => make("li", {}, value)));
  }

  function updateQuestionNav(prefix, index, length) {
    const prev = $(prefix + "-prev");
    const next = $(prefix + "-next");
    if (prev) prev.disabled = length < 2;
    if (next) next.disabled = length < 2;
  }

  function setSaving(saving, statusElement, message) {
    state.saving = saving;
    if (statusElement && message) statusElement.textContent = message;
    document.querySelectorAll(".decision-area button, .self-grade button, #similarity-prev, #similarity-next, #quiz-prev, #quiz-next, #quiz-random, #written-prev, #written-next").forEach((button) => { button.disabled = saving; });
    if (!saving) {
      updateQuestionNav("quiz", state.quizIndex, state.quizPool.length);
      updateQuestionNav("written", state.writtenIndex, state.writtenItems.length);
      updateQuestionNav("similarity", state.similarityIndex, state.similarityQueue.length);
    }
  }

  function loadSessionId() {
    let value = null;
    try { value = localStorage.getItem(SESSION_KEY); } catch (_) { /* no-op */ }
    if (!value) {
      value = "session-" + uuid();
      try { localStorage.setItem(SESSION_KEY, value); } catch (_) { /* no-op */ }
    }
    return value;
  }

  function uuid() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
    return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2) + "-" + Math.random().toString(36).slice(2);
  }

  function elapsedMs(questionId) {
    const startedAt = state.startedAtByQuestion.get(questionId);
    return startedAt === undefined ? null : Math.max(0, Math.round(performance.now() - startedAt));
  }
  function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }
  function safeCount(value) { return Number.isSafeInteger(Number(value)) && Number(value) >= 0 ? Number(value) : 0; }
  function identity(value) { return String(value); }
  function yearLabel(year) { return Number(year) === 2019 ? "令和元年" : Number(year) >= 2019 ? "令和" + (Number(year) - 2018) + "年" : "平成" + (Number(year) - 1988) + "年"; }
  function formatLabel(format) { return ({ regular: "択一式", multiple_blank: "多肢選択式", written: "記述式" })[format] || format; }
  function truthLabel(value) { return value === true ? "○ 正しい" : value === false ? "× 誤り" : ""; }
  function statusLabel(value) { return ({ confirmed: "現行法でも同じ", changed: "法改正等で変化", uncertain: "要確認" })[value] || value || "要確認"; }
  // 2026-12-10：condition など5種類に日本語名が無く、⑤に英語のまま出ていたので足した（application は役割の印「当てはめ（この事件の結論）」と紛れないよう「事例で問う」）。
  function relationLabel(value) { return ({ same_rule: "同じルール", wording_variant: "聞き方違い", opposite_claim: "逆の言い方", exception: "原則と例外", contrast: "比べて覚える", same_topic: "同じテーマ", condition: "条件", comparison: "見比べる", application: "事例で問う", parallel_rule: "並ぶルール", related_case: "関連判例" })[value] || value || "関連問題"; }
  function evidenceFormatLabel(value) { return ({ combination: "組合せ問題の肢", multiple_blank: "多肢選択式", written: "記述式", blank: "空欄補充（正解の語を入れた文章）" })[value] || ""; }
  function runStatusLabel(value) { return ({ completed: "完了", rate_limited: "レート制限", claude_failed: "実行失敗", invalid_stream: "応答形式エラー", invalid_outer_json: "応答形式エラー" })[value] || value; }
  function tierRank(value) { return value === "strict" ? 0 : 1; }
  function percentage(value) { return Number.isFinite(Number(value)) ? Math.round(Number(value) * 100) + "%" : "—"; }
  function countLabel(value) { return Number.isFinite(Number(value)) ? Number(value).toLocaleString("ja-JP") : "—"; }
  function normalizeText(value) { return String(value || "").normalize("NFKC").toLowerCase().replace(/\s+/g, ""); }
  function dateTimeLabel(value) { if (!value) return ""; const date = new Date(value); return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("ja-JP", { year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(date); }
  function pastItemMeta(item) { return yearLabel(item.examYear) + "・問" + item.questionNumber + "・肢" + item.choiceLabel; }

  function answerValue(answer) {
    if (!answer) return null;
    return answer.values !== undefined ? answer.values : answer.value;
  }

  function answersEqual(left, right) {
    if (left && typeof left === "object" && right && typeof right === "object") {
      const leftKeys = Object.keys(left).sort();
      const rightKeys = Object.keys(right).sort();
      return leftKeys.length === rightKeys.length && leftKeys.every((key, index) => key === rightKeys[index] && Number(left[key]) === Number(right[key]));
    }
    return Number(left) === Number(right);
  }

  function formatAnswer(value, question) {
    if (value && typeof value === "object") {
      const bank = new Map((((question || {}).content || {}).wordBank || []).map((word) => [Number(word.number), word.text]));
      return Object.entries(value).map(([blank, number]) => blank + "＝" + number + "（" + (bank.get(Number(number)) || "") + "）").join(" / ");
    }
    if (value === null || value === undefined) return "—";
    const choice = ((((question || {}).content || {}).choices) || []).find((item) => String(item.label) === String(value));
    return "選択肢 " + value + (choice && choice.text ? "\n" + choice.text : "");
  }

  function formatModelAnswer(value) {
    return displayValue(value).replace(/\s+(例[②③④])/g, "\n\n$1");
  }

  function similarityTruthText(item) {
    const check = state.checkById.get(item.questionId);
    const base = "出題時の判定：" + truthLabel(item.inferredTruth);
    if (!check || !["exact", "match-after-normalization", "mismatch"].includes(check.status)) {
      return base + "（取得元正答から推定・公式未照合）";
    }
    if (check.status === "exact" || check.status === "match-after-normalization") return base + "（公式正答と照合済み）";
    return base + "（正答の照合に注意が必要）";
  }

  function displayValue(value) {
    if (typeof value === "string" || typeof value === "number") return String(value);
    if (Array.isArray(value)) return value.map(displayValue).join("\n");
    if (value && typeof value === "object") {
      if (value.value !== undefined) return displayValue(value.value);
      if (value.values !== undefined) return displayValue(value.values);
      return Object.entries(value).map(([key, item]) => key + "：" + displayValue(item)).join("\n");
    }
    return "";
  }

  function verificationLabel(check) {
    if (!check) return "正解は取得元データによるものです（公式照合状態を取得できません）。";
    if (check.status === "exact" || check.status === "match-after-normalization") return "試験実施機関の公式正答と一致しています。";
    if (check.status === "mismatch") return check.format === "written" ? "公式答案例と取得元の答案例に文言差があります。誤答とは限らないため、両方を表示しています。" : "取得元正答と公式正答に差があるため、要確認です。";
    if (check.status === "unavailable") {
      if (check.reason === "official_reconciliation_not_run_for_subject") {
        return "この科目は公式正答との照合前のため、取得元に掲載された正答を表示しています。";
      }
      return "平成28・29年度は公式正答を取得できていないため、取得元に掲載された正答を表示しています。";
    }
    if (check.status === "unsupported") return "この問題は公式正答との照合対象外のため、取得元に掲載された正答を表示しています。";
    return "正答の照合状態：" + (check.status || "不明");
  }

  function decisionLabel(decision, relationType) {
    if (decision === "merge") return "同じ論点グループにまとめる";
    if (decision === "related") return "関連問題として残す（" + relationLabel(relationType) + "）";
    if (decision === "reject") return "関係ない";
    if (decision === "defer") return "あとで見る";
    return decision || "未確認";
  }

  function normalizeDecisionMap(raw) {
    const map = new Map();
    if (Array.isArray(raw)) raw.forEach((item) => { if (item.pairId || item.pair_id) map.set(item.pairId || item.pair_id, normalizeDecision(item)); });
    else if (raw && typeof raw === "object") Object.entries(raw).forEach(([id, item]) => map.set(id, normalizeDecision(item || {})));
    return map;
  }

  function normalizeDecision(item) {
    return Object.assign({}, item, {
      decision: item.decision,
      relationType: item.relationType || item.relation_type || null,
      decisionId: item.decisionId || item.decision_id || item.eventId || item.event_id || null,
      eventId: item.eventId || item.event_id || item.decisionId || item.decision_id || null
    });
  }

  // 外部リンクは、ここに挙げた先だけをリンクにする。ほかの先は、③根拠資料でもリンクにならず文字のまま出る。
  // カードで新しい先を使うときはここに足す（tests/test_basis_links.py が、③のURLが全部リンクになるかを見る）。
  function safeUrl(value) {
    if (!value) return false;
    try {
      const url = new URL(value);
      return url.protocol === "https:" && (
        /\.go\.jp$/i.test(url.hostname) || /\.lg\.jp$/i.test(url.hostname) ||
        url.hostname === "elaws.e-gov.go.jp" || url.hostname === "laws.e-gov.go.jp" ||
        url.hostname === "www.courts.go.jp" || url.hostname === "www.pro.goukakudojyo.com" ||
        url.hostname === "gyosei-shiken.or.jp" || url.hostname === "www.gyosei-shiken.or.jp" ||
        url.hostname === "www.city.nerima.tokyo.jp" || url.hostname === "yuhikaku.com" ||
        url.hostname === "ir.library.osaka-u.ac.jp"
      );
    } catch (_) { return false; }
  }

  function setSafeHref(anchor, value) {
    if (safeUrl(value)) {
      anchor.href = value;
      anchor.hidden = false;
    } else {
      anchor.removeAttribute("href");
      anchor.hidden = true;
    }
  }

  function scrollToPanelCard(node) {
    if (node) node.scrollIntoView({ behavior: motionBehavior(), block: "start" });
  }

  function motionBehavior() {
    return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  }

})();
