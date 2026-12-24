'use strict';

// 民法以外の科目（gyosei-d など）も同じ画面を使う。保存先と名前は、各ページの
// <html data-store-key data-drill-name> から受け取る。指定が無ければ民法D案のまま。
const STORE_KEY = document.documentElement.dataset.storeKey || 'minpoD:v1';
const DRILL_NAME = document.documentElement.dataset.drillName || '民法ドリルD案';
const STORE_VERSION = 1;
const MODES = {
  read: '最初の2周向けです。答え・解説・答え入り図を隠さず、章の8問を上から一気に読みます。',
  solve: '3周目以降向けです。素直／ひっかけと前問との差分を見て、1問ずつ○×します。',
  exam: '仕上げ向けです。人物をA・B・Cへ置き換え、章のヒント・論点名・素直／ひっかけ・差分を隠します。基準事例と今回の事実だけで判断します。',
};
const SVG_NS = 'http://www.w3.org/2000/svg';

const state = {
  data: null,
  cast: new Map(),
  store: loadStore(),
  mode: 'read',
  chapterId: null,
  index: 0,
  summary: null,
  diagramSerial: 0,
};

function blankStore() {
  return { version: STORE_VERSION, mode: 'read', chapters: {} };
}

function loadStore() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (!parsed || parsed.version !== STORE_VERSION || !parsed.chapters) return blankStore();
    return parsed;
  } catch (_err) {
    return blankStore();
  }
}

function saveStore() {
  state.store.mode = state.mode;
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state.store));
  } catch (_err) {
    const warning = document.getElementById('storage-warning');
    if (warning) warning.hidden = false;
  }
}

function blankCurrent() {
  return { index: 0, answers: {} };
}

function chapterRecord(chapterId) {
  if (!state.store.chapters[chapterId]) {
    state.store.chapters[chapterId] = {
      readRounds: 0,
      current: { solve: blankCurrent(), exam: blankCurrent() },
      sessions: { solve: [], exam: [] },
    };
  }
  const row = state.store.chapters[chapterId];
  if (!row.current) row.current = { solve: blankCurrent(), exam: blankCurrent() };
  if (!row.current.solve) row.current.solve = blankCurrent();
  if (!row.current.exam) row.current.exam = blankCurrent();
  if (!row.sessions) row.sessions = { solve: [], exam: [] };
  if (!row.sessions.solve) row.sessions.solve = [];
  if (!row.sessions.exam) row.sessions.exam = [];
  row.readRounds = Number(row.readRounds || 0);
  return row;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function svgEl(tag, attrs = {}, text) {
  const node = document.createElementNS(SVG_NS, tag);
  Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, String(value)));
  if (text !== undefined) node.textContent = text;
  return node;
}

function chapterById(id) {
  return state.data.chapters.find((chapter) => chapter.id === id);
}

function currentChapter() {
  return chapterById(state.chapterId);
}

function castAliases(chapter) {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  return new Map((chapter.castIds || []).map((id, index) => [id, letters[index]]));
}

function displayName(castId, chapter) {
  const cast = state.cast.get(castId);
  if (!cast) return castId;
  if (state.mode !== 'exam') return cast.name;
  return castAliases(chapter).get(castId) || cast.name;
}

// 「令和6年問28肢4」のような出題箇所から、合格道場の問題ページのURLを引く。
// 対応表 examLinks は年度と問番号（例 "2024-q28"）で引く。無ければ null を返して文字だけにする。
function examRefUrl(ref) {
  const match = /^(平成|令和)(元|\d+)年問(\d+)/.exec(String(ref || ''));
  if (!match) return null;
  const year = (match[1] === '平成' ? 1988 : 2018) + (match[2] === '元' ? 1 : Number(match[2]));
  const url = ((state.data && state.data.examLinks) || {})[`${year}-q${match[3]}`];
  return typeof url === 'string' && /^https:\/\/www\.pro\.goukakudojyo\.com\//.test(url) ? url : null;
}

function aliasText(value, chapter) {
  let result = String(value || '');
  if (state.mode !== 'exam') return result;
  const replacements = (chapter.castIds || [])
    .map((id) => ({ name: state.cast.get(id)?.name, alias: castAliases(chapter).get(id) }))
    .filter((row) => row.name && row.alias)
    .sort((a, b) => b.name.length - a.name.length);
  replacements.forEach(({ name, alias }) => {
    result = result.split(name).join(alias);
  });
  return result;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function appendRichText(target, value, chapter, scenario = false) {
  target.textContent = '';
  const names = (chapter.castIds || []).map((id) => ({
    id,
    token: displayName(id, chapter),
    color: state.mode === 'exam' ? '#1d2925' : (state.cast.get(id)?.color || '#1d2925'),
  })).filter((row) => row.token);
  const text = aliasText(value, chapter);
  // 問題文の色は語の種類だけで機械的に付くので、○×は割れない。カードのAと同じく赤は使わない。本番変換では色を付けない。
  const marks = { warn: false, mark: !scenario, plain: state.mode === 'exam' };
  if (!names.length) {
    target.append(...TextMarks.nodes(text, marks));
    return;
  }
  const tokenMap = new Map(names.map((row) => [row.token, row]));
  const pattern = new RegExp(`(${names.map((row) => escapeRegExp(row.token)).sort((a, b) => b.length - a.length).join('|')})`, 'g');
  text.split(pattern).forEach((part) => {
    const hit = tokenMap.get(part);
    if (!hit) {
      target.append(...TextMarks.nodes(part, marks));
      return;
    }
    const span = el('span', 'name', part);
    span.style.color = hit.color;
    target.appendChild(span);
  });
}

function setText(id, value) {
  document.getElementById(id).textContent = value;
}

function setMode(mode, options = {}) {
  if (!MODES[mode]) return;
  const changed = state.mode !== mode;
  state.mode = mode;
  state.summary = null;
  if (changed && state.chapterId) {
    const chapter = chapterById(state.chapterId);
    if (mode === 'read') state.index = 0;
    else if (chapter) {
      const savedIndex = Number(chapterRecord(chapter.id).current[mode].index || 0);
      state.index = Math.min(Math.max(savedIndex, 0), chapter.questions.length - 1);
    }
  }
  document.body.classList.toggle('exam-mode', mode === 'exam');
  document.querySelectorAll('.mode-button').forEach((button) => {
    button.setAttribute('aria-checked', String(button.dataset.mode === mode));
  });
  setText('mode-note', MODES[mode]);
  saveStore();
  if (options.skipRender) return;
  if (state.chapterId) renderStudy();
  else renderHome();
}

function chip(text, done = false) {
  return el('span', `meta-chip${done ? ' done' : ''}`, text);
}

function sessionSummary(chapterId, mode) {
  const sessions = chapterRecord(chapterId).sessions[mode];
  if (!sessions.length) return '未着手';
  const latest = sessions[sessions.length - 1];
  return `${sessions.length}周・直近 ${latest.correct}/${latest.total}`;
}

function renderHome() {
  state.chapterId = null;
  state.index = 0;
  state.summary = null;
  document.getElementById('home-view').hidden = false;
  document.getElementById('study-view').hidden = true;
  document.getElementById('summary-view').hidden = true;
  const grid = document.getElementById('chapter-grid');
  grid.textContent = '';

  state.data.chapters.forEach((chapter) => {
    const rec = chapterRecord(chapter.id);
    const card = el('article', 'chapter-card');
    const body = el('div');
    body.append(
      el('p', 'chapter-no', `第${chapter.number}章　${chapter.topic}　全${chapter.questions.length}問`),
      el('h3', '', chapter.title),
      el('p', 'lead', chapter.lead),
    );
    const meta = el('div', 'chapter-meta');
    meta.append(
      chip(`読む ${rec.readRounds}周`, rec.readRounds > 0),
      chip(`解く ${sessionSummary(chapter.id, 'solve')}`, rec.sessions.solve.length > 0),
      chip(`本番 ${sessionSummary(chapter.id, 'exam')}`, rec.sessions.exam.length > 0),
    );
    if (rec.readRounds >= 2 && !rec.sessions.solve.length) meta.append(chip('3周目：解く推奨', true));
    const skippable = chapter.questions.filter((question) => question.skipNote).length;
    if (skippable) meta.append(el('span', 'meta-chip skip', `△ ${chapter.questions.length}問中${skippable}問は飛ばしてよい（令和8年度の判断）`));
    if (chapter.guide) meta.append(el('span', 'meta-chip guide', '◆ 勘で解くコツあり'));
    body.appendChild(meta);

    const open = el('button', 'primary chapter-open');
    open.type = 'button';
    open.textContent = state.mode === 'read' ? '答えから読む' : state.mode === 'solve' ? '普通に解く' : '本番で解く';
    open.addEventListener('click', () => {
      openChapter(chapter.id, undefined, { push: true });
      // 一覧の下のほうから開いても、章は先頭から見せる。一覧のスクロール位置は
      // 履歴を積んだ時点でブラウザが覚えているので、戻ると元の場所へ戻る。
      window.scrollTo({ top: 0, behavior: 'instant' });
    });
    card.append(body, open);
    grid.appendChild(card);
  });
  updateHash();
}

function openChapter(chapterId, requestedIndex, options = {}) {
  const chapter = chapterById(chapterId);
  if (!chapter) return;
  state.chapterId = chapterId;
  const rec = chapterRecord(chapterId);
  if (state.mode === 'read') state.index = 0;
  else {
    const current = rec.current[state.mode];
    state.index = Number.isInteger(requestedIndex)
      ? Math.min(Math.max(requestedIndex, 0), chapter.questions.length - 1)
      : Math.min(Math.max(Number(current.index || 0), 0), chapter.questions.length - 1);
  }
  renderStudy(options);
}

function renderChapterHeader(chapter) {
  const exam = state.mode === 'exam';
  setText('chapter-number', exam ? `第${chapter.number}章　本番変換` : `第${chapter.number}章　${chapter.topic}`);
  setText('chapter-title', exam ? '共通事例を読んで○×を判断する' : aliasText(chapter.title, chapter));
  setText('chapter-lead', aliasText(chapter.lead, chapter));
  const goal = document.getElementById('chapter-goal');
  goal.replaceChildren(...TextMarks.nodes(aliasText(chapter.goal, chapter), { plain: exam }));
  renderMarksLegend();
  appendRichText(document.getElementById('base-scenario'), chapter.baseScenario, chapter, true);
  renderChapterGuide(chapter);
  const strip = document.getElementById('cast-strip');
  strip.textContent = '';
  (chapter.castIds || []).forEach((castId) => {
    const cast = state.cast.get(castId);
    if (!cast) return;
    const item = el('div', 'cast-chip');
    item.style.borderLeftColor = cast.color;
    item.append(el('strong', '', `${cast.emoji} ${displayName(castId, chapter)}`), el('span', '', aliasText(cast.role, chapter)));
    strip.appendChild(item);
  });
}

// 捨てる範囲で点を拾うための「勘で解くコツ」。章に guide があるときだけ、共通事例の上に出す。
// 本番変換は論点名を隠すので出さない。
function renderMarksLegend() {
  document.getElementById('marks-legend')?.remove();
  if (state.mode === 'exam') return;
  const legend = TextMarks.legend();
  legend.id = 'marks-legend';
  document.querySelector('.goal-box').after(legend);
}

// 回答後の解説と章の本文に、カードと同じ色を付ける。
function rich(tag, className, text) {
  const node = el(tag, className);
  node.append(...TextMarks.nodes(text));
  return node;
}

function renderChapterGuide(chapter) {
  document.getElementById('chapter-guide')?.remove();
  if (!chapter.guide || state.mode === 'exam') return;
  const box = el('details', 'guide-box');
  box.id = 'chapter-guide';
  box.open = true;
  box.appendChild(el('summary', '', chapter.guide.title));
  const list = el('ul');
  chapter.guide.items.forEach((item) => list.appendChild(rich('li', '', item)));
  box.appendChild(list);
  document.querySelector('.goal-box').after(box);
}

function renderStudy(options = {}) {
  const chapter = currentChapter();
  if (!chapter) return renderHome();
  state.summary = null;
  document.getElementById('home-view').hidden = true;
  document.getElementById('study-view').hidden = false;
  document.getElementById('summary-view').hidden = true;
  renderChapterHeader(chapter);

  const readList = document.getElementById('read-list');
  const single = document.getElementById('single-card');
  const finish = document.getElementById('read-finish');
  readList.textContent = '';
  single.textContent = '';
  if (state.mode === 'read') {
    setText('chapter-progress', `答えから読む・第${chapterRecord(chapter.id).readRounds + 1}周　全${chapter.questions.length}問`);
    chapter.questions.forEach((question, index) => readList.appendChild(renderQuestionCard(chapter, question, index, { reading: true })));
    finish.hidden = false;
  } else {
    const question = chapter.questions[state.index];
    const answer = chapterRecord(chapter.id).current[state.mode].answers[question.id];
    setText('chapter-progress', `${state.mode === 'solve' ? '普通に解く' : '本番変換'}　${state.index + 1} / ${chapter.questions.length}`);
    single.appendChild(renderQuestionCard(chapter, question, state.index, { answer }));
    finish.hidden = true;
  }
  updateHash(false, options);
}

function renderDelta(question, chapter, index) {
  const box = el('section', 'delta');
  // 1問目は前問が無いので、章の共通事例との差を出す。
  // resetには「基準事例へ戻る」ものと「基準事例から離れる」ものがあり、どちらかは「今回」の文に書いてある。
  const first = index === 0;
  const reset = question.delta.transition === 'reset';
  const heading = first ? '章の共通事例から変えた1点'
    : reset ? '小系列を切り替える（いくつかの事実をまとめて変える）'
    : '前問から変わった1点';
  box.appendChild(el('h3', '', heading));
  const grid = el('div', 'delta-grid');
  const before = el('div');
  before.append(el('small', '', first ? '元' : '前'), el('p', '', aliasText(question.delta.before, chapter)));
  const now = el('div');
  now.append(el('small', '', '今回'), el('p', '', aliasText(question.delta.now, chapter)));
  grid.append(before, el('div', 'arrow', '→'), now);
  box.append(grid, el('p', 'unchanged', aliasText(question.delta.same, chapter)));
  return box;
}

function renderQuestionCard(chapter, question, index, options = {}) {
  const reading = Boolean(options.reading);
  // 「飛ばす」を押した問は未回答と同じに描く。あとから戻って解くこともできる。
  const answered = options.answer && !options.answer.skipped ? options.answer : null;
  const card = el('article', `question-card${question.skipNote ? ' skippable' : ''}`);
  card.id = `question-${question.id}`;

  const head = el('div', 'question-head');
  const badges = el('div', 'badges');
  if (state.mode !== 'exam') {
    badges.appendChild(el('span', 'badge topic', question.topic));
    badges.appendChild(el('span', `badge kind ${question.kind}`, question.kind === 'trap' ? 'ひっかけ' : '素直'));
  } else {
    badges.appendChild(el('span', 'badge topic', '本番変換'));
  }
  if (question.skipNote) badges.appendChild(el('span', 'badge skip', '△ 飛ばしてよい（令和8年度の判断）'));
  // 問のID。押すとその問を直接開くリンクになる（分析ページなどからIDで指せるように）。
  const meta = el('div', 'q-meta');
  const idLink = el('a', 'q-id', question.id);
  idLink.href = `#id=${encodeURIComponent(question.id)}`;
  idLink.title = 'この問へのリンク';
  meta.append(idLink, el('span', 'q-no', `${index + 1} / ${chapter.questions.length}`));
  head.append(badges, meta);
  card.appendChild(head);
  // 本番変換は論点名を隠すので、論点が分かる理由の文も出さない。
  if (question.skipNote && state.mode !== 'exam') card.appendChild(el('p', 'skip-note', question.skipNote));
  const headCount = card.childNodes.length;

  const scenario = el('p', 'current-scenario');
  appendRichText(scenario, question.currentScenario, chapter, true);
  card.appendChild(scenario);
  if (state.mode !== 'exam') card.appendChild(renderDelta(question, chapter, index));

  const statement = el('p', 'statement');
  appendRichText(statement, question.statement, chapter);
  card.appendChild(statement);
  card.appendChild(renderDiagramFigure(chapter, question, false));

  if (!reading) {
    const row = el('div', 'answer-row');
    [
      { value: true, label: '○ 正しい', className: 'o' },
      { value: false, label: '× 誤り', className: 'x' },
    ].forEach((choice) => {
      const button = el('button', `answer-button ${choice.className}`, choice.label);
      button.type = 'button';
      if (answered) {
        button.disabled = true;
        if (answered.selected === choice.value) button.classList.add('picked');
      }
      button.addEventListener('click', () => answerQuestion(question.id, choice.value));
      row.appendChild(button);
    });
    card.appendChild(row);
  }

  // 読みのたすけ（assets/plain-words.js）の「型の印」は、回答した後か、答えから読む周回だけ出す。
  if (reading || answered) card.dataset.pwAnswered = '1';
  if (reading || answered) card.appendChild(renderExplanation(chapter, question, reading, answered));
  if (!reading) card.appendChild(renderNavigation(chapter, question, Boolean(answered)));
  // 「答えから読む」では飛ばしてよい問を畳む。中身は消さず、開けば全部読める。
  if (reading && question.skipNote) {
    const fold = el('details', 'skip-fold');
    fold.appendChild(el('summary', '', '開いて読む'));
    Array.from(card.childNodes).slice(headCount).forEach((node) => fold.appendChild(node));
    card.appendChild(fold);
  }
  return card;
}

function renderNavigation(chapter, question, answered) {
  const nav = el('div', 'nav-row');
  const current = chapterRecord(chapter.id).current[state.mode];
  const firstUnanswered = chapter.questions.findIndex((item) => !current.answers[item.id]);
  const atLast = state.index === chapter.questions.length - 1;
  const complete = firstUnanswered === -1;
  const previous = el('button', 'ghost', '← 前の問題');
  previous.type = 'button';
  previous.disabled = state.index === 0;
  previous.addEventListener('click', () => moveQuestion(-1));
  const next = el('button', 'primary', atLast ? (complete ? '章の結果を見る' : '未回答の問題へ →') : '次の問題 →');
  next.type = 'button';
  next.disabled = !answered;
  next.addEventListener('click', () => {
    if (atLast && complete) finishRound();
    else if (atLast) moveToQuestion(firstUnanswered);
    else moveQuestion(1);
  });
  nav.append(previous);
  if (question.skipNote && !answered) {
    const skip = el('button', 'primary skip-button', '飛ばす →');
    skip.type = 'button';
    skip.addEventListener('click', () => skipQuestion(question.id));
    nav.append(skip);
  } else {
    nav.append(next);
  }
  return nav;
}

// 飛ばした問は回答として数えない。記録は章の結果へ進むためだけに持つ。
function skipQuestion(questionId) {
  const chapter = currentChapter();
  if (!chapter || state.mode === 'read') return;
  const current = chapterRecord(chapter.id).current[state.mode];
  current.answers[questionId] = { skipped: true, at: new Date().toISOString() };
  saveStore();
  const firstUnanswered = chapter.questions.findIndex((item) => !current.answers[item.id]);
  if (state.index < chapter.questions.length - 1) moveQuestion(1);
  else if (firstUnanswered === -1) finishRound();
  else moveToQuestion(firstUnanswered);
}

function answerQuestion(questionId, selected) {
  const chapter = currentChapter();
  if (!chapter || state.mode === 'read') return;
  const question = chapter.questions.find((item) => item.id === questionId);
  if (!question) return;
  const current = chapterRecord(chapter.id).current[state.mode];
  if (current.answers[questionId] && !current.answers[questionId].skipped) return;
  current.answers[questionId] = {
    selected,
    correct: selected === question.answer,
    at: new Date().toISOString(),
  };
  current.index = state.index;
  saveStore();
  renderStudy();
  document.getElementById(`question-${questionId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function moveQuestion(delta) {
  const chapter = currentChapter();
  if (!chapter) return;
  moveToQuestion(state.index + delta);
}

function moveToQuestion(index) {
  const chapter = currentChapter();
  if (!chapter || state.mode === 'read') return;
  state.index = Math.min(Math.max(index, 0), chapter.questions.length - 1);
  chapterRecord(chapter.id).current[state.mode].index = state.index;
  saveStore();
  renderStudy();
  document.getElementById('study-view').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function answerMark(answer) {
  return answer ? '○' : '×';
}

function renderExplanation(chapter, question, reading, answered) {
  const ex = question.explanation;
  const box = el('section', 'explanation');
  let verdictText;
  let verdictClass;
  if (reading) {
    verdictText = `答え ${answerMark(question.answer)}`;
    verdictClass = 'read';
  } else if (answered.correct) {
    verdictText = `正解　答えは ${answerMark(question.answer)}`;
    verdictClass = 'correct';
  } else {
    verdictText = `不正解　答えは ${answerMark(question.answer)}`;
    verdictClass = 'wrong';
  }
  box.append(el('p', `verdict ${verdictClass}`, verdictText), rich('p', 'answer-summary', aliasText(ex.summary, chapter)));
  // 対応する学習カードがある問は、答えのすぐ下にカードへのリンクを出す。
  // 以前は開閉式の欄の奥（条文リンクの隣）に置いていて、見つけにくかった（2026-10-22に移した）。
  if (question.cardId) {
    const jump = el('p', 'card-jump');
    const cardLink = el('a', '', 'この論点の学習カードを開く →');
    cardLink.href = `../?cardId=${encodeURIComponent(question.cardId)}#study`;
    jump.appendChild(cardLink);
    box.appendChild(jump);
  }

  const flow = el('div', 'logic-flow');
  [
    ['決め手の事実', ex.fact],
    ['正確なルール', ex.rule],
    ['この事例の結論', ex.conclusion],
  ].forEach(([label, value], index) => {
    const article = el('article');
    article.append(el('small', '', label), el('strong', '', aliasText(value, chapter)));
    flow.appendChild(article);
    if (index < 2) flow.appendChild(el('span', 'logic-arrow', '→'));
  });
  box.appendChild(flow);

  // 暗記で通す章（memorizeOnly。処分性・原告適格・訴えの利益）では、理由の欄を出さない。
  // AGENTS.md §5.1：この範囲は判例の結論を事案ごとに覚えるだけにする（2026-11-05、利用者の依頼）。
  if (!chapter.memorizeOnly) {
    const reasons = el('div', 'reason-grid');
    const protectedSide = el('article');
    protectedSide.append(el('h3', '', '誰を守る？'), rich('p', '', aliasText(`${ex.protectWho}。${ex.why}`, chapter)));
    const opposite = el('article');
    opposite.append(el('h3', '', '反対の結論だと何が困る？'), rich('p', '', aliasText(ex.ifOpposite, chapter)));
    reasons.append(protectedSide, opposite);
    box.appendChild(reasons);

    const sense = el('section', 'sense-box');
    sense.append(el('h3', '', '法律家の常識へ補正'), rich('p', '', aliasText(ex.legalSense, chapter)));
    box.appendChild(sense);
  }
  box.appendChild(renderDiagramFigure(chapter, question, true));

  const deep = el('details', 'deep-details');
  deep.open = reading;
  deep.appendChild(el('summary', '', '負ける側に残る救済・根拠を確認'));
  const deepGrid = el('div', 'deep-grid');
  const remedy = el('article');
  remedy.append(
    el('h3', '', 'この結論で終わりにしない'),
    rich('p', '', aliasText(ex.remedy || chapter.remedyGuide || '別の契約上・手続上の救済がないかを確認します。', chapter)),
  );
  deepGrid.appendChild(remedy);
  // どの本試験で問われた論点かを示す。原文は載せず、年度・問・肢だけを出す。
  // 合格道場の問題ページへ飛べるようにする（直近10年に加え、2026-10-22に利用者の指示で旧10年も）。
  // chapters.json の examLinks に無い出題は文字だけになる。
  if ((question.examRefs || []).length) {
    const refs = el('article', 'exam-refs');
    const line = el('p');
    question.examRefs.forEach((ref, index) => {
      if (index) line.appendChild(document.createTextNode('／'));
      const url = examRefUrl(ref);
      if (url) {
        const link = el('a', '', ref);
        link.href = url;
        link.target = '_blank';
        link.rel = 'noreferrer';
        line.appendChild(link);
      } else {
        line.appendChild(document.createTextNode(ref));
      }
    });
    refs.append(el('h3', '', '本試験での出題'), line);
    deepGrid.appendChild(refs);
  }
  const links = el('div', 'links');
  (question.legalBasis || []).forEach((basis) => {
    const link = el('a', '', basis.label);
    link.href = basis.url;
    link.target = '_blank';
    link.rel = 'noreferrer';
    links.appendChild(link);
  });
  deepGrid.appendChild(links);
  deep.appendChild(deepGrid);
  box.appendChild(deep);
  box.append(rich('p', 'minimum', aliasText(ex.minimum, chapter)), el('p', 'next-preview', aliasText(ex.next, chapter)));
  return box;
}

function cloneNodes(chapter, question) {
  const diagram = question.diagram || {};
  const hidden = new Set(diagram.hiddenNodes || []);
  const labels = diagram.nodeLabels || {};
  const nodes = chapter.diagram.nodes
    .filter((node) => !hidden.has(node.id))
    .map((node) => ({ ...node, label: labels[node.id] || node.label }));
  (diagram.extraNodes || []).forEach((node) => nodes.push({ ...node }));
  return nodes;
}

function wrapText(value, limit = 15) {
  const lines = [];
  let current = '';
  let width = 0;
  for (const character of String(value || '')) {
    const charWidth = /[\x20-\x7e]/.test(character) ? 0.55 : 1;
    if (current && width + charWidth > limit) {
      lines.push(current);
      current = '';
      width = 0;
    }
    current += character;
    width += charWidth;
  }
  if (current) lines.push(current);
  return lines;
}

function clipPoint(box, target) {
  const dx = target.cx - box.cx;
  const dy = target.cy - box.cy;
  if (!dx && !dy) return { x: box.cx, y: box.cy };
  const sx = dx ? (box.width / 2 + 3) / Math.abs(dx) : Infinity;
  const sy = dy ? (box.height / 2 + 3) / Math.abs(dy) : Infinity;
  const scale = Math.min(sx, sy);
  return { x: box.cx + dx * scale, y: box.cy + dy * scale };
}

function boxesOverlap(a, b, margin = 3) {
  return a.x < b.x + b.w - margin && b.x < a.x + a.w - margin
    && a.y < b.y + b.h - margin && b.y < a.y + a.h - margin;
}

// 線のラベルを中点へ固定で置くと、隣の枠や別のラベルに重なる。枠は後から上に描くので、
// 重なったラベルは枠の下へ隠れて読めなくなる。線に沿った位置と、線と直角方向のずらし幅を
// 順に試し、何にもぶつからない場所を選ぶ。A案（static/minpo-a/app.js）と同じやり方。
function placeEdgeLabel(start, end, width, height, occupied) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  let fallback = null;
  // 判定する矩形を6px膨らませて margin 0 で見る。これで置けた場所は必ず3px以上あく。
  const gap = 6;
  for (const t of [0.5, 0.4, 0.6, 0.3, 0.7, 0.22, 0.78, 0.15, 0.85]) {
    // ±5（120px）までで置けないとき、上下に並んだ枠の間の短い線では横に逃がしきれない。
    // 枠の幅（182px）を越えられるよう±8まで試す。±5までで置けていた位置は変わらない。
    for (const step of [0, -1, 1, -2, 2, -3, 3, -4, 4, -5, 5, -6, 6, -7, 7, -8, 8]) {
      const x = start.x + dx * t + nx * step * 24;
      const y = start.y + dy * t + ny * step * 24;
      if (!fallback) fallback = { x, y };
      const rect = {
        x: x - width / 2 - gap / 2, y: y - height / 2 - gap / 2,
        w: width + gap, h: height + gap,
      };
      if (!occupied.some((other) => boxesOverlap(rect, other, 0))) return { x, y };
    }
  }
  return fallback;
}

function renderDiagramFigure(chapter, question, answerDiagram) {
  const figure = el('figure', 'diagram');
  figure.appendChild(el('figcaption', '', answerDiagram ? '答えを入れた関係図（回答後）' : '今回の事実だけを描いた関係図'));
  const box = el('div', 'diagram-box');
  box.appendChild(renderDiagram(chapter, question, answerDiagram));
  figure.append(box, el('p', 'diagram-hint', '図は横へスクロールできます'));
  return figure;
}

function renderDiagram(chapter, question, answerDiagram) {
  state.diagramSerial += 1;
  const unique = `d-${chapter.id}-${question.id}-${state.diagramSerial}`.replace(/[^A-Za-z0-9_-]/g, '');
  const nodes = cloneNodes(chapter, question);
  const castAliasesMap = castAliases(chapter);
  const nodeWidth = 182;
  const column = 215;
  const row = 132;
  const pad = 26;
  const boxes = new Map();

  nodes.forEach((node) => {
    const cast = node.castId ? state.cast.get(node.castId) : null;
    let label = aliasText(node.label, chapter);
    const title = cast
      ? (state.mode === 'exam' ? castAliasesMap.get(node.castId) : `${cast.emoji} ${cast.name}`)
      : label;
    if (!cast) label = '';
    const lines = wrapText(label, 15);
    const height = cast ? 50 + lines.length * 15 : 48;
    boxes.set(node.id, {
      node,
      cast,
      title,
      lines,
      width: nodeWidth,
      height,
      cx: pad + Number(node.x) * column + nodeWidth / 2,
      cy: pad + Number(node.y) * row + height / 2,
    });
  });

  let maxX = 680;
  let maxY = 260;
  boxes.forEach((item) => {
    maxX = Math.max(maxX, item.cx + item.width / 2 + pad);
    maxY = Math.max(maxY, item.cy + item.height / 2 + pad);
  });
  const svg = svgEl('svg', { role: 'img', 'aria-label': answerDiagram ? '答えを入れた人物関係図' : '今回の事実関係図', viewBox: `0 0 ${Math.ceil(maxX)} ${Math.ceil(maxY)}` });
  const defs = svgEl('defs');
  const colors = { normal: '#52625b', yes: '#176a52', no: '#ad4138', amber: '#8a6310' };
  Object.entries(colors).forEach(([name, color]) => {
    const marker = svgEl('marker', { id: `${unique}-${name}`, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' });
    marker.appendChild(svgEl('path', { d: 'M 0 0 L 10 5 L 0 10 z', fill: color }));
    defs.appendChild(marker);
  });
  svg.appendChild(defs);

  // ラベルを置くときに避けるもの。人物と物の枠から始めて、置いたラベルを足していく。
  const occupied = [];
  boxes.forEach((item) => {
    occupied.push({
      x: item.cx - item.width / 2, y: item.cy - item.height / 2,
      w: item.width, h: item.height,
    });
  });
  // ラベルは枠より後に描く。逃がしきれなかったときでも枠の下へ隠れないようにする。
  const labelLayer = svgEl('g');
  const labelBounds = [];

  const factEdges = question.diagram?.edges || [];
  const edges = answerDiagram ? [...factEdges, ...(question.answerEdges || [])] : factEdges;
  const styleMap = {
    solid: { color: colors.normal, width: 2, dash: '', marker: 'normal' },
    bold: { color: colors.yes, width: 2.7, dash: '', marker: 'yes' },
    dashed: { color: colors.amber, width: 2, dash: '7 5', marker: 'amber' },
    thin: { color: '#9aa8a2', width: 1.4, dash: '4 4', marker: 'normal' },
    'answer-yes': { color: colors.yes, width: 3.2, dash: '', marker: 'yes' },
    'answer-no': { color: colors.no, width: 3.2, dash: '', marker: 'no' },
  };

  edges.forEach((edge, index) => {
    const from = boxes.get(edge.from);
    const to = boxes.get(edge.to);
    if (!from || !to) return;
    const style = styleMap[edge.style] || styleMap.solid;
    const start = clipPoint(from, to);
    const end = clipPoint(to, from);
    const path = svgEl('path', {
      d: `M ${start.x} ${start.y} L ${end.x} ${end.y}`,
      fill: 'none',
      stroke: style.color,
      'stroke-width': style.width,
      'stroke-linecap': 'round',
      'marker-end': `url(#${unique}-${style.marker})`,
    });
    if (style.dash) path.setAttribute('stroke-dasharray', style.dash);
    svg.appendChild(path);

    if (edge.label) {
      const lines = wrapText(aliasText(edge.label, chapter), 12);
      const width = Math.max(58, ...lines.map((line) => line.length * 12 + 14));
      const height = lines.length * 14 + 9;
      const spot = placeEdgeLabel(start, end, width, height, occupied);
      occupied.push({ x: spot.x - width / 2, y: spot.y - height / 2, w: width, h: height });
      labelLayer.appendChild(svgEl('rect', { class: 'edge-label-box', x: spot.x - width / 2, y: spot.y - height / 2, width, height, rx: 5, fill: '#fffef9', stroke: style.color, 'stroke-width': .8 }));
      lines.forEach((line, lineIndex) => {
        labelLayer.appendChild(svgEl('text', { x: spot.x, y: spot.y - height / 2 + 15 + lineIndex * 14, 'text-anchor': 'middle', 'font-size': 11, 'font-weight': 700, fill: style.color }, line));
      });
      labelBounds.push({ x: spot.x - width / 2, y: spot.y - height / 2, w: width, h: height });
    }
  });

  boxes.forEach((item) => {
    const color = state.mode === 'exam' ? '#68746f' : (item.cast?.color || '#68746f');
    svg.appendChild(svgEl('rect', {
      class: 'node-box',
      x: item.cx - item.width / 2,
      y: item.cy - item.height / 2,
      width: item.width,
      height: item.height,
      rx: item.cast ? 10 : 6,
      fill: item.cast ? '#fff' : '#f1f5f2',
      stroke: color,
      'stroke-width': item.cast ? 2 : 1.4,
      'stroke-dasharray': item.cast ? '' : '5 4',
    }));
    svg.appendChild(svgEl('text', { x: item.cx, y: item.cy - item.height / 2 + 20, 'text-anchor': 'middle', 'font-size': item.cast ? 14 : 13, 'font-weight': 800, fill: color }, item.title));
    item.lines.forEach((line, lineIndex) => {
      svg.appendChild(svgEl('text', { x: item.cx, y: item.cy - item.height / 2 + 40 + lineIndex * 15, 'text-anchor': 'middle', 'font-size': 11.5, fill: '#68746f' }, line));
    });
  });
  svg.appendChild(labelLayer);

  // 逃がしたラベルが外へはみ出すことがあるので、置いたものすべてを囲む範囲へviewBoxを広げる。
  let minX = 0;
  let minY = 0;
  labelBounds.forEach((rect) => {
    minX = Math.min(minX, rect.x - pad);
    minY = Math.min(minY, rect.y - pad);
    maxX = Math.max(maxX, rect.x + rect.w + pad);
    maxY = Math.max(maxY, rect.y + rect.h + pad);
  });
  svg.setAttribute(
    'viewBox',
    `${Math.floor(minX)} ${Math.floor(minY)} ${Math.ceil(maxX - minX)} ${Math.ceil(maxY - minY)}`,
  );
  return svg;
}

function finishRound() {
  const chapter = currentChapter();
  if (!chapter || state.mode === 'read') return;
  const rec = chapterRecord(chapter.id);
  const current = rec.current[state.mode];
  const answers = chapter.questions.map((question) => current.answers[question.id]).filter(Boolean);
  if (answers.length !== chapter.questions.length) {
    const firstUnanswered = chapter.questions.findIndex((question) => !current.answers[question.id]);
    if (firstUnanswered >= 0) moveToQuestion(firstUnanswered);
    return;
  }
  const solved = answers.filter((answer) => !answer.skipped);
  // 全問を飛ばしたら周回として記録せず、章一覧へ戻る（正答率が出せない）。
  if (!solved.length) {
    rec.current[state.mode] = blankCurrent();
    saveStore();
    goHome();
    return;
  }
  const session = {
    at: new Date().toISOString(),
    total: solved.length,
    correct: solved.filter((answer) => answer.correct).length,
    skipped: answers.length - solved.length,
  };
  rec.sessions[state.mode].push(session);
  rec.current[state.mode] = blankCurrent();
  saveStore();
  showSummary({ mode: state.mode, ...session });
}

function completeReadRound() {
  const chapter = currentChapter();
  if (!chapter) return;
  const rec = chapterRecord(chapter.id);
  rec.readRounds += 1;
  saveStore();
  showSummary({ mode: 'read', round: rec.readRounds });
}

function showSummary(summary) {
  const chapter = currentChapter();
  if (!chapter) return;
  state.summary = summary;
  document.getElementById('home-view').hidden = true;
  document.getElementById('study-view').hidden = true;
  document.getElementById('summary-view').hidden = false;
  setText('summary-title', `第${chapter.number}章　${chapter.title}`);
  if (summary.mode === 'read') {
    setText('summary-result', `答えから読む：第${summary.round}周を記録しました。${summary.round >= 2 ? '次は「普通に解く」へ進めます。' : 'もう1周、答えから読むのがおすすめです。'}`);
  } else {
    const modeName = summary.mode === 'solve' ? '普通に解く' : '本番変換';
    const skippedText = summary.skipped ? `・${summary.skipped}問は飛ばしました` : '';
    setText('summary-result', `${modeName}：${summary.correct} / ${summary.total}正解（${Math.round(summary.correct / summary.total * 100)}%）${skippedText}`);
  }
  renderSummaryTable(chapter);
  document.getElementById('switch-solve').hidden = summary.mode !== 'read';
  updateHash(true);
}

function renderSummaryTable(chapter) {
  const table = chapter.summaryTable;
  setText('summary-caption', table.caption);
  setText('summary-note', table.note);
  const thead = document.getElementById('summary-thead');
  const tbody = document.getElementById('summary-tbody');
  thead.textContent = '';
  tbody.textContent = '';
  const headRow = el('tr');
  table.headers.forEach((header) => headRow.appendChild(el('th', '', aliasText(header, chapter))));
  thead.appendChild(headRow);
  table.rows.forEach((row) => {
    const tr = el('tr');
    row.forEach((value) => tr.appendChild(rich('td', '', aliasText(value, chapter))));
    tbody.appendChild(tr);
  });
}

function repeatChapter() {
  state.index = 0;
  state.summary = null;
  if (state.mode !== 'read') chapterRecord(state.chapterId).current[state.mode] = blankCurrent();
  saveStore();
  renderStudy();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// 1枚のページの中で表示を切り替えているので、履歴は自分で積む。積むのは
// 「章一覧から章を開いた」ときだけ。問の移動・結果画面・モード切替は上書きにする
// （8問解いたあと戻るボタンを8回押させない）。戻るボタンは popstate で受ける。
const HISTORY_CHAPTER = 'drillD:chapter';
let restoringHistory = false;

function updateHash(summary = false, options = {}) {
  const params = new URLSearchParams();
  params.set('mode', state.mode);
  if (state.chapterId) {
    params.set('chapter', state.chapterId);
    if (state.mode !== 'read') params.set('q', String(state.index + 1));
    if (summary) params.set('summary', '1');
  }
  const url = `#${params.toString()}`;
  if (options.push && !restoringHistory) history.pushState({ drillD: HISTORY_CHAPTER }, '', url);
  else history.replaceState(state.chapterId ? history.state : null, '', url);
}

// 画面内の「章一覧へ」。章一覧から開いた章なら履歴を1つ戻し、戻るボタンと同じ動きにする
// （一覧の履歴を二重に積まない）。URLで直接開いた章は、その場で一覧に書き換える。
function goHome() {
  if (state.chapterId && history.state && history.state.drillD === HISTORY_CHAPTER) history.back();
  else renderHome();
}

function showRoute(route, mode) {
  setMode(mode, { skipRender: true });
  if (route.chapter && chapterById(route.chapter)) {
    if (route.summary) {
      state.chapterId = route.chapter;
      state.index = route.index;
      const summary = savedSummary(route.chapter, mode);
      if (summary) showSummary(summary);
      else openChapter(route.chapter, route.index);
    } else openChapter(route.chapter, route.index);
    if (route.focusId) requestAnimationFrame(() => focusQuestion(route.focusId));
  } else renderHome();
}

// 戻る・進むボタン。モードはURLから戻さない（章の中で「解く」に切り替えてから戻ると、
// 一覧のURLには古いモードが残っているため）。いまの設定のまま表示し直す。
function onPopState() {
  if (!state.data) return;
  restoringHistory = true;
  try {
    showRoute(parseHash(), state.mode);
  } finally {
    restoringHistory = false;
  }
}

function parseHash() {
  const params = new URLSearchParams(location.hash.replace(/^#/, ''));
  return {
    mode: params.get('mode'),
    chapter: params.get('chapter'),
    index: Math.max(0, Number(params.get('q') || 1) - 1),
    summary: params.get('summary') === '1',
    ...questionRoute(params.get('id')),
  };
}

// `#id=kenpo-d-hr-002` のように問のIDで開く。章と位置はデータから引く。
function questionRoute(id) {
  if (!id || !state.data) return {};
  for (const chapter of state.data.chapters) {
    const index = chapter.questions.findIndex((question) => question.id === id);
    if (index >= 0) return { chapter: chapter.id, index, focusId: id };
  }
  return {};
}

function focusQuestion(id) {
  const card = document.getElementById(`question-${id}`);
  if (!card) return;
  card.classList.add('focused');
  card.scrollIntoView({ block: 'start' });
}

function savedSummary(chapterId, mode) {
  const rec = chapterRecord(chapterId);
  if (mode === 'read') return rec.readRounds ? { mode: 'read', round: rec.readRounds } : null;
  const sessions = rec.sessions[mode] || [];
  const latest = sessions[sessions.length - 1];
  return latest ? { mode, ...latest } : null;
}

function resetAll() {
  if (!window.confirm(DRILL_NAME + 'の読了・回答記録をすべて消します。通常の学習カード履歴と本番SQLiteには影響しません。')) return;
  state.store = blankStore();
  state.mode = 'read';
  saveStore();
  setMode('read', { skipRender: true });
  renderHome();
}

function bind() {
  const techniqueLink = el('a', 'technique-link', '選択肢の絞り方は「絞り込みテクニック」へ →');
  techniqueLink.href = '../technique/';
  document.getElementById('mode-note').after(techniqueLink);
  document.querySelectorAll('.mode-button').forEach((button) => {
    button.addEventListener('click', () => setMode(button.dataset.mode));
  });
  document.querySelectorAll('[data-action="home"]').forEach((button) => button.addEventListener('click', goHome));
  window.addEventListener('popstate', onPopState);
  document.getElementById('reset-all').addEventListener('click', resetAll);
  document.getElementById('complete-read').addEventListener('click', completeReadRound);
  document.getElementById('repeat-chapter').addEventListener('click', repeatChapter);
  document.getElementById('switch-solve').addEventListener('click', () => {
    setMode('solve', { skipRender: true });
    state.index = 0;
    chapterRecord(state.chapterId).current.solve = blankCurrent();
    saveStore();
    renderStudy();
  });
}

async function init() {
  bind();
  try {
    const response = await fetch('chapters.json', { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    state.data = await response.json();
    state.cast = new Map(state.data.cast.map((cast) => [cast.id, cast]));
    setText('as-of', `法令基準日 ${state.data.asOf}`);
    const initial = parseHash();
    const initialMode = MODES[initial.mode] ? initial.mode : (MODES[state.store.mode] ? state.store.mode : 'read');
    showRoute(initial, initialMode);
  } catch (error) {
    const grid = document.getElementById('chapter-grid');
    grid.textContent = `問題データを読み込めませんでした。${error.message}`;
  }
}

init();
