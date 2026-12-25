const storageKey = "fireant-web-session-v1";
const membersKey = "fireant-web-members-v1";
const libraryKey = "fireant-web-library-v1";
const navButtons = [...document.querySelectorAll(".nav-button")];
const panels = [...document.querySelectorAll("[data-view-panel]")];
const form = document.querySelector("#session-form");
const tablesSelect = document.querySelector("#tables");
const boardsSelect = document.querySelector("#boards-per-round");
const phantomInput = document.querySelector("#phantom");
const skipInput = document.querySelector("#skip");
const relayInput = document.querySelector("#relay");
const arrowInput = document.querySelector("#arrow-switch");
const sessionNameInput = document.querySelector("#session-name");
const memberList = document.querySelector("#member-list");
const pairGrid = document.querySelector("#pair-grid");
let selectedMemberIds = new Set();
let activeBoard = 1;
let activeEntryKey = null;
let boardAdvanceTimer = null;
let pendingBoardAdvance = null;
let editingSessionId = null;

function currentMovement() { return form.elements.movement.value; }
function currentScoring() { return form.elements.scoring.value; }
function roundsFor(movement, tables) { return movement === "howell" ? tables * 2 - 1 : tables; }

function showView(name) {
  const panelName = ["home", "setup", "assign", "tcards", "icards", "scoring", "results", "library"].includes(name) ? name : "placeholder";
  panels.forEach((panel) => panel.classList.toggle("is-visible", panel.dataset.viewPanel === panelName));
  navButtons.forEach((button) => button.classList.toggle("is-active", button.dataset.view === name));
  if (panelName === "placeholder") {
    const labels = { tcards: ["Table cards", "Howell table cards will use the confirmed session movement."], icards: ["Individual cards", "Howell individual cards will match the table-card movement."], scoring: ["Enter and score results", "Traveller entry, scoring and results follow in later stages."] };
    const [title, copy] = labels[name] || ["Coming next", "This part of the workflow will be connected later."];
    document.querySelector("#placeholder-title").textContent = title;
    document.querySelector("#placeholder-copy").textContent = copy;
  }
  if (panelName === "assign") renderAssignmentView();
  if (panelName === "tcards") renderTCards();
  if (panelName === "icards") renderICards();
  if (panelName === "scoring") renderScoring();
  if (panelName === "results") renderResults();
  if (panelName === "library") renderLibrary();
  if (panelName !== "scoring") cancelPendingBoardAdvance();
}

function rebuildTableOptions() {
  const movement = currentMovement();
  const previous = Number(tablesSelect.value) || (movement === "howell" ? 2 : 6);
  const [min, max] = movement === "howell" ? [2, 6] : [6, 11];
  tablesSelect.replaceChildren(...Array.from({ length: max - min + 1 }, (_, index) => {
    const option = document.createElement("option"); option.value = min + index; option.textContent = `${min + index}`; return option;
  }));
  tablesSelect.value = String(Math.min(max, Math.max(min, previous)));
  document.querySelector("#movement-help").textContent = movement === "howell" ? "Howell supports 2–6 tables and 2×tables − 1 rounds." : "Mitchell supports 6–11 tables with rounds equal to tables.";
  document.querySelector("#mitchell-options").classList.toggle("is-hidden", movement !== "mitchell");
  updateForm();
}

function rebuildBoardOptions() {
  const rounds = roundsFor(currentMovement(), Number(tablesSelect.value));
  const previous = Number(boardsSelect.value) || 1;
  const max = Math.max(1, Math.floor(36 / rounds));
  boardsSelect.replaceChildren(...Array.from({ length: max }, (_, index) => {
    const option = document.createElement("option"); option.value = index + 1; option.textContent = `${index + 1}`; return option;
  }));
  boardsSelect.value = String(Math.min(max, previous));
}

function updateForm() {
  rebuildBoardOptions();
  const movement = currentMovement();
  const tables = Number(tablesSelect.value);
  const rounds = roundsFor(movement, tables);
  const boards = Number(boardsSelect.value);
  const totalBoards = rounds * boards;
  const evenMitchell = movement === "mitchell" && tables % 2 === 0;
  const phantomAllowed = movement === "mitchell" || tables >= 3;
  phantomInput.disabled = !phantomAllowed;
  if (!phantomAllowed) phantomInput.checked = false;
  document.querySelector("#skip-row").classList.toggle("is-hidden", !evenMitchell);
  document.querySelector("#relay-row").classList.toggle("is-hidden", !evenMitchell);
  if (!evenMitchell) { skipInput.checked = false; relayInput.checked = false; }
  if (skipInput.checked && phantomInput.checked) skipInput.checked = false;
  arrowInput.max = String(rounds);
  document.querySelector("#rounds").textContent = rounds;
  document.querySelector("#total-boards").textContent = totalBoards;
  document.querySelector("#setup-summary-heading").textContent = `${movement === "howell" ? "Howell" : "Mitchell"} · ${tables} tables`;
  document.querySelector("#review-rounds").textContent = rounds;
  document.querySelector("#review-boards").textContent = totalBoards;
  document.querySelector("#review-scoring").textContent = currentScoring() === "imps" ? "IMPs" : "Matchpoints";
  document.querySelector("#review-session-name").textContent = sessionNameInput.value.trim() || "Not named";
  document.querySelector("#review-pairs").textContent = movement === "howell" ? tables * 2 : `${tables} NS + ${tables} EW`;
  const phantomNumber = tables * 2;
  document.querySelector("#review-phantom").textContent = phantomInput.checked ? `Pair #${phantomNumber}` : "None";
  document.querySelector("#phantom-help").textContent = phantomInput.checked ? `Pair #${phantomNumber} will be the phantom.` : "The highest pair number will be the phantom.";
  document.querySelector("#form-message").textContent = "";
}

function readSession() { try { return JSON.parse(localStorage.getItem(storageKey)); } catch { return null; } }
function readMembers() { try { return JSON.parse(localStorage.getItem(membersKey)) || []; } catch { return []; } }
function writeMembers(members) { localStorage.setItem(membersKey, JSON.stringify(members)); }
function makeId() { return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`; }
function readLibrary() { try { const value=JSON.parse(localStorage.getItem(libraryKey)); return Array.isArray(value) ? value : []; } catch { return []; } }
function writeLibrary(sessions) { localStorage.setItem(libraryKey, JSON.stringify(sessions)); }
function saveSession(session) {
  const now=new Date().toISOString();
  session.id=session.id||makeId();
  session.createdAt=session.createdAt||session.savedAt||now;
  session.updatedAt=now;
  session.savedAt=now;
  localStorage.setItem(storageKey,JSON.stringify(session));
  const sessions=readLibrary(); const index=sessions.findIndex((item)=>item.id===session.id);
  if(index>=0) sessions[index]=session; else sessions.push(session);
  writeLibrary(sessions);
  return session;
}
function migrateLegacySession() {
  const current=readSession();
  if(!current) return;
  if(!current.id || !readLibrary().some((item)=>item.id===current.id)) saveSession(current);
}
function sessionDisplayName(session) { return session?.name?.trim() || "Untitled Session"; }
function safeFilename(value) { return value.trim().replace(/[^a-z0-9]+/gi,"_").replace(/^_+|_+$/g,"") || "BridgeAnt_Session"; }

function pairKeysFor(session) {
  if (!session) return [];
  if (session.movement === "howell") {
    const phantom = session.phantom ? session.tables * 2 : null;
    return Array.from({ length: session.tables * 2 }, (_, index) => String(index + 1)).filter((key) => Number(key) !== phantom);
  }
  const keys = [];
  for (const line of ["NS", "EW"]) for (let number = 1; number <= session.tables; number += 1) keys.push(`${line}-${number}`);
  if (session.phantom) return keys.filter((key) => key !== `EW-${session.tables}`);
  return keys;
}

function displayPairKey(key) {
  if (!key.includes("-")) return `Pair #${key}`;
  const [line, number] = key.split("-");
  return `${line} #${number}`;
}

const howellPatterns = {
  2: {
    pairings: [[[1,2],[3,4]], [[1,3],[4,2]], [[1,4],[2,3]]],
    sets: [[1,1], [2,2], [3,3]]
  },
  3: {
    pairings: [[[6,1],[5,2],[4,3]], [[6,2],[1,3],[5,4]], [[6,3],[2,4],[1,5]], [[6,4],[3,5],[2,1]], [[6,5],[4,1],[3,2]]],
    sets: [[1,4,2], [2,4,3], [3,1,2], [4,1,3], [5,5,5]]
  },
  4: {
    pairings: [[[8,1],[6,3],[2,7],[5,4]], [[8,2],[7,4],[3,1],[6,5]], [[8,3],[1,5],[4,2],[7,6]], [[8,4],[2,6],[5,3],[1,7]], [[8,5],[3,7],[6,4],[2,1]], [[8,6],[4,1],[7,5],[3,2]], [[8,7],[5,2],[1,6],[4,3]]],
    sets: [[1,4,6,7], [2,5,7,1], [3,6,1,2], [4,7,2,3], [5,1,3,4], [6,2,4,5], [7,3,5,6]]
  },
  5: {
    pairings: [[[10,1],[8,9],[6,4],[7,3],[2,5]], [[10,2],[9,1],[7,5],[8,4],[3,6]], [[10,3],[1,2],[8,6],[9,5],[4,7]], [[10,4],[2,3],[9,7],[1,6],[5,8]], [[10,5],[3,4],[1,8],[2,7],[6,9]], [[10,6],[4,5],[2,9],[3,8],[7,1]], [[10,7],[5,6],[3,1],[4,9],[8,2]], [[10,8],[6,7],[4,2],[5,1],[9,3]], [[10,9],[7,8],[5,3],[6,2],[1,4]]],
    sets: [[1,2,3,8,9], [2,3,4,9,1], [3,4,5,1,2], [4,5,6,2,3], [5,6,7,3,4], [6,7,8,4,5], [7,8,9,5,6], [8,9,1,6,7], [9,1,2,7,8]]
  },
  6: {
    pairings: [[[12,1],[11,4],[10,8],[5,2],[9,3],[6,7]], [[12,2],[1,5],[11,9],[6,3],[10,4],[7,8]], [[12,3],[2,6],[1,10],[7,4],[11,5],[8,9]], [[12,4],[3,7],[2,11],[8,5],[1,6],[9,10]], [[12,5],[4,8],[3,1],[9,6],[2,7],[10,11]], [[12,6],[5,9],[4,2],[10,7],[3,8],[11,1]], [[12,7],[6,10],[5,3],[11,8],[4,9],[1,2]], [[12,8],[7,11],[6,4],[1,9],[5,10],[2,3]], [[12,9],[8,1],[7,5],[2,10],[6,11],[3,4]], [[12,10],[9,2],[8,6],[3,11],[7,1],[4,5]], [[12,11],[10,3],[9,7],[4,1],[8,2],[5,6]]],
    sets: [[1,2,7,8,10,11], [2,3,8,9,11,1], [3,4,9,10,1,2], [4,5,10,11,2,3], [5,6,11,1,3,4], [6,7,1,2,4,5], [7,8,2,3,5,6], [8,9,3,4,6,7], [9,10,4,5,7,8], [10,11,5,6,8,9], [11,1,6,7,9,10]]
  }
};

function buildHowellSchedule(session) {
  if (!session || session.movement !== "howell") return null;
  const pattern = howellPatterns[session.tables];
  if (!pattern) return null;
  const boardsPerSet = session.boardsPerRound;
  return pattern.pairings.map((tables, roundIndex) => tables.map(([ns, ew], tableIndex) => {
    const set = pattern.sets[roundIndex][tableIndex];
    const start = (set - 1) * boardsPerSet + 1;
    return { round: roundIndex + 1, table: tableIndex + 1, ns, ew, boards: Array.from({ length: boardsPerSet }, (_, index) => start + index) };
  }));
}

function boardLabel(boards) {
  if (!boards.length) return "—";
  return boards.length === 1 ? String(boards[0]) : `${boards[0]}–${boards[boards.length - 1]}`;
}

function assignedPairName(session, pair) {
  const ids = session?.assignments?.[String(pair)] || [];
  const members = readMembers();
  return ids.map((id) => members.find((member) => member.id === id)?.name).filter(Boolean).join(" & ");
}

function cardAvailability(container, notice, exportButton, session) {
  container.replaceChildren();
  const message = !session ? "Prepare a session before generating movement cards." : session.movement !== "howell" ? "tCards and iCards are provided only for Howell movements." : null;
  notice.classList.toggle("is-hidden", !message); notice.textContent = message || ""; exportButton.disabled = Boolean(message);
  return !message;
}

function makeTable(headers, rows) {
  const table = document.createElement("table"); table.className = "movement-table";
  const thead = document.createElement("thead"); const headerRow = document.createElement("tr");
  headers.forEach((header) => { const th = document.createElement("th"); th.textContent = header; headerRow.append(th); }); thead.append(headerRow);
  const tbody = document.createElement("tbody");
  rows.forEach((values) => { const tr = document.createElement("tr"); values.forEach((value) => { const td = document.createElement("td"); td.textContent = value; tr.append(td); }); tbody.append(tr); });
  table.append(thead, tbody); return table;
}

function tableCardData(session) {
  const schedule = buildHowellSchedule(session); if (!schedule) return [];
  const location = new Map(); schedule.flat().forEach((item) => { location.set(`${item.round}-${item.ns}`, `T${item.table} NS`); location.set(`${item.round}-${item.ew}`, `T${item.table} EW`); });
  const phantom = session.phantom ? session.tables * 2 : null;
  return Array.from({ length: session.tables }, (_, index) => {
    const table = index + 1;
    const rows = schedule.map((round) => round[index]).map((item) => {
      const ns = item.ns === phantom ? null : item.ns; const ew = item.ew === phantom ? null : item.ew;
      const next = (pair) => item.round === session.rounds ? "End" : location.get(`${item.round + 1}-${pair}`) || "—";
      return { ...item, ns, ew, nsNext: ns ? next(ns) : "—", ewNext: ew ? next(ew) : "—" };
    });
    return { table, rows };
  });
}

function individualCardData(session) {
  const schedule = buildHowellSchedule(session); if (!schedule) return [];
  const phantom = session.phantom ? session.tables * 2 : null; const cards = new Map();
  for (let pair = 1; pair <= session.tables * 2; pair += 1) if (pair !== phantom) cards.set(pair, []);
  schedule.flat().forEach((item) => {
    if (item.ns !== phantom) cards.get(item.ns).push({ round:item.round, table:item.table, direction:"N/S", opponent:item.ew === phantom ? null : item.ew, boards:item.ew === phantom ? [] : item.boards });
    if (item.ew !== phantom) cards.get(item.ew).push({ round:item.round, table:item.table, direction:"E/W", opponent:item.ns === phantom ? null : item.ns, boards:item.ns === phantom ? [] : item.boards });
  });
  return [...cards].map(([pair, rows]) => ({ pair, rows }));
}

function renderTCards() {
  const session = readSession(); const grid = document.querySelector("#tcards-grid"); const notice = document.querySelector("#tcards-notice"); const button = document.querySelector("#export-tcards");
  if (!cardAvailability(grid, notice, button, session)) return;
  document.querySelector("#tcards-description").textContent = `Howell · ${session.tables} tables · ${session.rounds} rounds · ${session.totalBoards} boards${session.phantom ? ` · Phantom #${session.tables * 2}` : ""}`;
  tableCardData(session).forEach((card) => { const article = document.createElement("article"); article.className = "movement-card"; const heading = document.createElement("h2"); heading.textContent = `Table ${card.table}`; article.append(heading, makeTable(["Round","N/S","E/W","Boards","NS→","EW→"], card.rows.map((row) => [row.round, row.ns ?? "—", row.ew ?? "—", boardLabel(row.boards), row.nsNext, row.ewNext]))); grid.append(article); });
}

function renderICards() {
  const session = readSession(); const grid = document.querySelector("#icards-grid"); const notice = document.querySelector("#icards-notice"); const button = document.querySelector("#export-icards");
  if (!cardAvailability(grid, notice, button, session)) return;
  document.querySelector("#icards-description").textContent = `Howell · ${session.tables} tables · ${session.rounds} rounds · ${session.totalBoards} boards${session.phantom ? ` · Phantom #${session.tables * 2}` : ""}`;
  individualCardData(session).forEach((card) => { const article = document.createElement("article"); article.className = "movement-card"; const heading = document.createElement("h2"); const names = assignedPairName(session, card.pair); heading.textContent = `Pair ${card.pair}${names ? ` · ${names}` : ""}`; article.append(heading, makeTable(["Round","Table","Direction","Opponents","Boards"], card.rows.map((row) => [row.round, row.opponent ? row.table : "Sit-out", row.opponent ? row.direction : "—", row.opponent ?? "—", boardLabel(row.boards)]))); grid.append(article); });
}

function buildSessionSchedule(session) {
  if (!session) return null;
  if (session.movement === "howell") return buildHowellSchedule(session);
  const tables = session.tables; const boardsPerSet = session.boardsPerRound; const arrow = session.arrowSwitch;
  return Array.from({ length: tables }, (_, roundIndex) => {
    const round = roundIndex + 1; const skipOffset = session.skip && tables % 2 === 0 && round > tables / 2 ? 1 : 0;
    return Array.from({ length: tables }, (_, tableIndex) => {
      const table = tableIndex + 1; let ns = table; let ew = tables + ((table + round - 2 + (session.relay ? 0 : skipOffset)) % tables) + 1;
      if (arrow === round) [ns, ew] = [ew, ns];
      let set = ((table - round) % tables + tables) % tables + 1;
      if (session.relay && (table === 1 || table === tables)) set = ((1 - round) % tables + tables) % tables + 1;
      const start = (set - 1) * boardsPerSet + 1;
      return { round, table, ns, ew, boards: Array.from({ length: boardsPerSet }, (_, index) => start + index) };
    });
  });
}

function pairLabelForNumber(session, pair) {
  if (session.movement === "howell") return `#${pair}`;
  return pair <= session.tables ? `NS ${pair}` : `EW ${pair - session.tables}`;
}

function vulnerabilityForBoard(board) {
  const cycle = ["None","N/S","E/W","Both","N/S","E/W","Both","None","E/W","Both","None","N/S","Both","None","N/S","E/W"];
  return cycle[(board - 1) % 16];
}

function isVulnerable(board, declarer) {
  const vulnerability = vulnerabilityForBoard(board);
  const side = declarer === "N" || declarer === "S" ? "N/S" : "E/W";
  return vulnerability === "Both" || vulnerability === side;
}

function duplicateScore(entry, board) {
  if (entry.adjustment !== "normal") return null;
  if (entry.contract === "pass") return 0;
  if (!entry.level || !entry.suit || !entry.declarer || entry.result === "") return null;
  const level = Number(entry.level); const result = Number(entry.result); const vulnerable = isVulnerable(board, entry.declarer); const multiplier = entry.doubled === "xx" ? 4 : entry.doubled === "x" ? 2 : 1;
  if (result < 0) {
    const under = -result; let penalty;
    if (multiplier === 1) penalty = under * (vulnerable ? 100 : 50);
    else if (vulnerable) penalty = 200 + Math.max(0, under - 1) * 300;
    else penalty = under === 1 ? 100 : under <= 3 ? 100 + (under - 1) * 200 : 500 + (under - 3) * 300;
    if (multiplier === 4) penalty *= 2;
    const declarerScore = -penalty; return entry.declarer === "N" || entry.declarer === "S" ? declarerScore : -declarerScore;
  }
  const perTrick = entry.suit === "C" || entry.suit === "D" ? 20 : 30;
  const base = entry.suit === "NT" ? 40 + (level - 1) * 30 : level * perTrick;
  const contractPoints = base * multiplier; let score = contractPoints;
  score += contractPoints >= 100 ? (vulnerable ? 500 : 300) : 50;
  if (multiplier === 2) score += 50; if (multiplier === 4) score += 100;
  if (level === 6) score += vulnerable ? 750 : 500; if (level === 7) score += vulnerable ? 1500 : 1000;
  if (result > 0) {
    if (multiplier === 1) score += result * (entry.suit === "C" || entry.suit === "D" ? 20 : 30);
    else score += result * (vulnerable ? 200 : 100) * (multiplier === 4 ? 2 : 1);
  }
  return entry.declarer === "N" || entry.declarer === "S" ? score : -score;
}

function boardRows(session, board) {
  const schedule = buildSessionSchedule(session); if (!schedule) return [];
  const phantom = session.phantom ? session.tables * 2 : null;
  return schedule.flat().filter((item) => item.boards.includes(board) && item.ns !== phantom && item.ew !== phantom);
}

function defaultEntry() { return { contract:"", level:"", suit:"", doubled:"", declarer:"", result:"", adjustment:"normal", status:"played", leadSuit:"", leadRank:"" }; }
function entryComplete(entry) { return entry.status === "notplayed" || entry.adjustment !== "normal" || entry.contract === "pass" || Boolean(entry.level && entry.suit && entry.declarer && entry.result !== ""); }

function travellerRecords(session, board) {
  return boardRows(session, board).map((row) => {
    const key = `${row.round}-${row.table}`;
    const entry = { ...defaultEntry(), ...(session.results?.[board]?.[key] || {}) };
    return { ...row, key, entry, score: duplicateScore(entry, board) };
  });
}

function matchpointScoresForBoard(session, board) {
  const records = travellerRecords(session, board);
  const eligible = records.filter(({ entry, score }) => score !== null || entry.adjustment !== "normal");
  if (!eligible.length) return new Map();
  const top = 2 * (eligible.length - 1);
  const scored = records.filter(({ entry, score }) => entry.adjustment === "normal" && score !== null);
  const result = new Map();
  scored.forEach((record) => {
    let ns = 0;
    scored.forEach((other) => {
      if (record.key === other.key) return;
      if (record.score > other.score) ns += 2;
      else if (record.score === other.score) ns += 1;
    });
    result.set(record.key, { ns, ew: top - ns, top });
  });
  records.forEach((record) => {
    const percentage = { ave:0.5, "ave+":0.6, "ave-":0.4 }[record.entry.adjustment];
    if (percentage !== undefined) result.set(record.key, { ns:top * percentage, ew:top * (1 - percentage), top });
  });
  return result;
}

function impsFromDifference(value) {
  const bounds = [10,40,80,120,160,210,260,310,360,420,490,590,740,890,1090,1290,1490,1740,1990,2240,2490,2990,3490,3990];
  const index = bounds.findIndex((bound) => Math.abs(value) <= bound);
  return index < 0 ? 24 : index;
}

function crossImpScoresForBoard(session, board) {
  const records = travellerRecords(session, board);
  const scored = records.filter(({ score }) => score !== null);
  const result = new Map();
  records.forEach((record) => {
    if (!entryComplete(record.entry)) return;
    if (scored.length < 2 || record.score === null) { result.set(record.key, { ns:0, ew:0 }); return; }
    let total = 0;
    scored.forEach((other) => {
      if (record.key === other.key) return;
      const difference = record.score - other.score;
      total += (difference >= 0 ? 1 : -1) * impsFromDifference(difference);
    });
    const ns = total / (scored.length - 1);
    result.set(record.key, { ns, ew:-ns });
  });
  return result;
}

function boardCalculatedScores(session, board) {
  return session.scoring === "imps" ? crossImpScoresForBoard(session, board) : matchpointScoresForBoard(session, board);
}

function assignmentKeyForPair(session, pair) {
  if (session.movement === "howell") return String(pair);
  return pair <= session.tables ? `NS-${pair}` : `EW-${pair - session.tables}`;
}

function playerNamesForPair(session, pair) {
  const ids = session.assignments?.[assignmentKeyForPair(session, pair)] || [];
  const members = readMembers();
  return ids.map((id) => members.find((member) => member.id === id)?.name).filter(Boolean).join(" & ");
}

function sessionIsComplete(session) {
  if (!session) return false;
  for (let board = 1; board <= session.totalBoards; board += 1) {
    const stored = session.results?.[board] || {};
    if (!boardRows(session, board).every((row) => entryComplete({ ...defaultEntry(), ...(stored[`${row.round}-${row.table}`] || {}) }))) return false;
  }
  return true;
}

function sessionStandings(session) {
  const totals = new Map();
  const addMatchpoints = (pair, points, top) => { const current=totals.get(pair)||{pair,totalMP:0,totalTop:0}; current.totalMP+=points; current.totalTop+=top; totals.set(pair,current); };
  const addImps = (pair, points) => { const current=totals.get(pair)||{pair,totalIMPs:0}; current.totalIMPs+=points; totals.set(pair,current); };
  for (let board = 1; board <= session.totalBoards; board += 1) {
    const calculated = boardCalculatedScores(session, board);
    travellerRecords(session, board).forEach((record) => {
      const score = calculated.get(record.key); if (!score) return;
      if (session.scoring === "imps") { addImps(record.ns,score.ns); addImps(record.ew,score.ew); }
      else { addMatchpoints(record.ns,score.ns,score.top); addMatchpoints(record.ew,score.ew,score.top); }
    });
  }
  const values = [...totals.values()].map((item) => session.scoring === "imps" ? { ...item, score:item.totalIMPs } : { ...item, percentage:item.totalTop ? item.totalMP / item.totalTop : 0, score:item.totalTop ? item.totalMP / item.totalTop * 100 : 0 });
  const sortField = (field) => field.sort((a,b)=>b.score-a.score || a.pair-b.pair);
  if (session.movement === "mitchell") return [sortField(values.filter((item)=>item.pair<=session.tables)),sortField(values.filter((item)=>item.pair>session.tables))];
  return [sortField(values)];
}

function rankedField(field) {
  let rank = 0;
  return field.map((item,index) => { if (index === 0 || Math.abs(item.score - field[index-1].score) >= 0.1) rank=index+1; return { ...item, rank }; });
}

function roundedMasterpoints(value) {
  const scaled=value*100; const lower=Math.floor(scaled); const fraction=scaled-lower;
  const rounded=fraction>0.500000001 ? lower+1 : fraction<0.499999999 ? lower : lower%2===0 ? lower : lower+1;
  return rounded/100;
}

function placingAward(place,winner) { return place===1 ? winner : place===2 ? winner*0.7 : winner/(place-1); }

function masterpointAwards(session, fields) {
  const directional=session.movement === "mitchell"; const minimumTables=directional ? 4 : 2;
  if (session.tables < minimumTables || session.totalBoards < 12) return new Map();
  const weight=(session.masterpointColour||"green") === "red" ? 2.5 : 1.5;
  const winner=session.tables*(directional ? 0.02 : 0.04)*weight*Math.min(1,session.totalBoards/24);
  const awards=new Map();
  fields.forEach((field) => {
    const awardPlaces=Math.floor(field.length/2); let index=0;
    while(index<field.length) {
      let tiedEnd=index;
      while(tiedEnd+1<field.length && Math.abs(field[tiedEnd].score-field[tiedEnd+1].score)<0.1) tiedEnd+=1;
      if(index<awardPlaces) {
        const last=Math.min(tiedEnd,awardPlaces-1); let available=0;
        for(let place=index;place<=last;place+=1) available+=placingAward(place+1,winner);
        const shared=roundedMasterpoints(available/(tiedEnd-index+1));
        for(let tied=index;tied<=tiedEnd;tied+=1) awards.set(field[tied].pair,shared);
      }
      index=tiedEnd+1;
    }
  });
  return awards;
}

function saveTravellerEntry(session, board, key, entry) {
  session.results = session.results || {}; session.results[board] = session.results[board] || {}; session.results[board][key] = entry; saveSession(session);
}

function entryContractLabel(entry) {
  if (entry.contract === "pass") return "Pass Out";
  if (entry.status === "notplayed") return entry.adjustment === "normal" ? "Not Played" : `Not Played · ${entry.adjustment.toUpperCase()}`;
  if (!entry.level || !entry.suit) return "—";
  const suit = { C:"♣️", D:'<span class="outline-suit">♢</span>', H:'<span class="outline-suit">♡</span>', S:"♠️", NT:"NT" }[entry.suit];
  const lead = entry.leadSuit ? ` · Lead ${{ C:"♣️", D:'<span class="outline-suit">♢</span>', H:'<span class="outline-suit">♡</span>', S:"♠️" }[entry.leadSuit]}${entry.leadRank || ""}` : "";
  return `${entry.level}${suit}${entry.doubled ? entry.doubled.toUpperCase() : ""}${entry.declarer ? ` by ${entry.declarer}` : ""}${lead}`;
}

function quickRack(id, options, selected, onSelect) {
  const rack = document.querySelector(`#${id}`); rack.replaceChildren();
  const clearAvailable = selected !== "" && selected !== null && selected !== undefined && selected !== "played" && selected !== "normal";
  options.forEach(([value,label]) => { const button=document.createElement("button"); const isClear=label === "Clear"; button.type="button"; button.textContent=label; button.className=`quick-button${!isClear && String(value)===String(selected) ? " is-selected" : ""}${isClear ? ` is-clear${clearAvailable ? " is-available" : ""}` : ""}`; if (label === "♡" || label === "♢") button.classList.add("has-outline-suit"); button.addEventListener("click",()=>onSelect(value)); rack.append(button); });
}

function advanceAfterEntry(session, key) {
  const rows=boardRows(session,activeBoard); const index=rows.findIndex((row)=>`${row.round}-${row.table}`===key);
  if (index >= 0 && index < rows.length - 1) activeEntryKey=`${rows[index+1].round}-${rows[index+1].table}`;
  else if (activeBoard < session.totalBoards) {
    pendingBoardAdvance=activeBoard+1;
    boardAdvanceTimer=setTimeout(()=>{ activeBoard=pendingBoardAdvance; activeEntryKey=null; pendingBoardAdvance=null; boardAdvanceTimer=null; renderScoring(); },3000);
  }
}

function cancelPendingBoardAdvance() {
  if (boardAdvanceTimer) clearTimeout(boardAdvanceTimer);
  boardAdvanceTimer=null; pendingBoardAdvance=null;
}

function renderQuickEntry(session, row, key, entry) {
  const disabled = !row; document.querySelector("#quick-entry").classList.toggle("is-disabled", disabled);
  document.querySelector("#selected-entry-hint").textContent = row ? `Entering ${pairLabelForNumber(session,row.ns)} v ${pairLabelForNumber(session,row.ew)} · Round ${row.round}, Table ${row.table}` : "Select a pairing, then use the buttons alongside.";
  if (!row) { ["quick-level","quick-suit","quick-double","quick-declarer","quick-lead-suit","quick-lead-rank","quick-result","quick-offset","quick-status","quick-adjustment"].forEach((id)=>document.querySelector(`#${id}`).replaceChildren()); return; }
  const commit = (changes,advance=false) => { cancelPendingBoardAdvance(); Object.assign(entry,changes); saveTravellerEntry(session,activeBoard,key,entry); if(advance) advanceAfterEntry(session,key); renderScoring(); };
  quickRack("quick-level",[[1,"1"],[2,"2"],[3,"3"],[4,"4"],[5,"5"],[6,"6"],[7,"7"]],entry.level,(value)=>commit({level:value,contract:"bid"}));
  quickRack("quick-suit",[["C","♣️"],["D","♢"],["H","♡"],["S","♠️"],["NT","NT"]],entry.suit,(value)=>commit({suit:value,contract:"bid"}));
  quickRack("quick-double",[["x","X"],["xx","XX"],["","Clear"]],entry.doubled,(value)=>commit({doubled:value}));
  quickRack("quick-declarer",[["N","N"],["E","E"],["S","S"],["W","W"]],entry.declarer,(value)=>commit({declarer:value}));
  quickRack("quick-lead-suit",[["C","♣️"],["D","♢"],["H","♡"],["S","♠️"]],entry.leadSuit,(value)=>commit({leadSuit:value}));
  quickRack("quick-lead-rank",[["2","2"],["3","3"],["4","4"],["5","5"],["6","6"],["7","7"],["8","8"],["9","9"],["10","10"],["A","A"],["K","K"],["Q","Q"],["J","J"]],entry.leadRank,(value)=>commit({leadRank:value}));
  const resultMode = entry.result === "" ? "" : Number(entry.result) === 0 ? "=" : Number(entry.result) > 0 ? "+" : "-";
  quickRack("quick-result",[["=","="],["+","+"],["-","−"]],resultMode,(value)=>{ if (value === "=") commit({result:"0"},true); else commit({result:value === "+" ? "1" : "-1"}); });
  const maxOffset = resultMode === "+" ? Math.max(0,7-Number(entry.level||7)) : resultMode === "-" ? Number(entry.level||1)+6 : 0;
  quickRack("quick-offset",Array.from({length:maxOffset},(_,index)=>[index+1,String(index+1)]),Math.abs(Number(entry.result||0)),(value)=>commit({result:String(resultMode === "-" ? -Number(value) : Number(value))},true));
  quickRack("quick-status",[["played","Played"],["pass","Pass Out"],["notplayed","Not Played"],["clear","Clear"]],entry.contract === "pass" ? "pass" : entry.status,(value)=>{ if(value === "pass") commit({contract:"pass",status:"played",level:"",suit:"",doubled:"",declarer:"",result:"",adjustment:"normal"},true); else if(value === "notplayed") commit({contract:"",status:"notplayed",level:"",suit:"",doubled:"",declarer:"",result:""}); else if(value === "clear") commit(defaultEntry()); else commit({status:"played",contract:entry.contract === "pass" ? "" : entry.contract,adjustment:"normal"}); });
  const showAdjustment=entry.status === "notplayed"; document.querySelector("#quick-adjustment-group").classList.toggle("is-hidden",!showAdjustment);
  quickRack("quick-adjustment",[["ave","Ave"],["ave+","Ave+"],["ave-","Ave−"],["normal","Clear"]],entry.adjustment,(value)=>commit({adjustment:value},value!=="normal"));
}

function renderScoring() {
  const session = readSession(); const notice = document.querySelector("#scoring-notice"); const tbody = document.querySelector("#traveller-rows"); const boardGrid = document.querySelector("#board-grid"); tbody.replaceChildren(); boardGrid.replaceChildren();
  const unavailable = !session ? "Prepare a session before entering travellers." : !session.assignmentsConfirmedAt ? "Complete and save all player assignments before entering travellers." : null;
  notice.classList.toggle("is-hidden", !unavailable); notice.textContent = unavailable || ""; document.querySelector("#complete-entry").disabled = Boolean(unavailable);
  const advanceNotice=document.querySelector("#board-advance"); advanceNotice.classList.toggle("is-hidden",!pendingBoardAdvance); document.querySelector("#board-advance-text").textContent=pendingBoardAdvance ? `Board ${activeBoard} saved · moving to Board ${pendingBoardAdvance}` : "Board saved";
  if (!session) { document.querySelector("#board-entry-description").textContent = "Choose a prepared session to begin."; renderQuickEntry(null,null,null,defaultEntry()); return; }
  activeBoard = Math.min(Math.max(1, activeBoard), session.totalBoards);
  let completedBoards = 0;
  for (let board = 1; board <= session.totalBoards; board += 1) {
    const expected = boardRows(session, board); const stored = session.results?.[board] || {}; const complete = expected.length > 0 && expected.every((row) => entryComplete(stored[`${row.round}-${row.table}`] || defaultEntry()));
    if (complete) completedBoards += 1;
    const button = document.createElement("button"); button.type = "button"; button.className = `board-button${board === activeBoard ? " is-active" : ""}${complete ? " is-complete" : ""}`; button.textContent = board; button.addEventListener("click", () => { cancelPendingBoardAdvance(); activeBoard = board; activeEntryKey=null; renderScoring(); }); boardGrid.append(button);
  }
  document.querySelector("#entry-progress").textContent = `${completedBoards} of ${session.totalBoards} boards complete`;
  document.querySelector("#scoring-heading").textContent = `Board ${activeBoard}`;
  document.querySelector("#board-vulnerability").textContent = `Vulnerability · ${vulnerabilityForBoard(activeBoard)}`;
  const rows = boardRows(session, activeBoard);
  document.querySelector("#board-entry-description").textContent = `${rows.length} result${rows.length === 1 ? "" : "s"} expected · ${session.scoring === "imps" ? "IMPs" : "Matchpoints"}`;
  document.querySelector("#board-score-heading-ns").textContent = session.scoring === "imps" ? "NS X-IMPs" : "NS MPs";
  document.querySelector("#board-score-heading-ew").textContent = session.scoring === "imps" ? "EW X-IMPs" : "EW MPs";
  document.querySelector("#previous-board").disabled = activeBoard === 1; document.querySelector("#next-board").disabled = activeBoard === session.totalBoards;
  if (unavailable) { renderQuickEntry(session,null,null,defaultEntry()); return; }
  if (!rows.some((row)=>`${row.round}-${row.table}`===activeEntryKey)) activeEntryKey=rows.length ? `${rows[0].round}-${rows[0].table}` : null;
  const calculatedScores=boardCalculatedScores(session,activeBoard);
  rows.forEach((movementRow) => {
    const key = `${movementRow.round}-${movementRow.table}`; const entry = { ...defaultEntry(), ...(session.results?.[activeBoard]?.[key] || {}) }; const tr = document.createElement("tr"); tr.className=key===activeEntryKey ? "is-active" : ""; tr.tabIndex=0; tr.addEventListener("click",()=>{activeEntryKey=key;renderScoring();}); tr.addEventListener("keydown",(event)=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();activeEntryKey=key;renderScoring();}});
    const pairing=document.createElement("td"); pairing.innerHTML=`<strong>${pairLabelForNumber(session,movementRow.ns)} v ${pairLabelForNumber(session,movementRow.ew)}</strong><small>Round ${movementRow.round} · Table ${movementRow.table}</small>`;
    const contractCell=document.createElement("td"); contractCell.innerHTML=entryContractLabel(entry);
    const resultCell=document.createElement("td"); resultCell.textContent=entry.contract === "pass" ? "PO" : entry.status === "notplayed" ? "NP" : entry.result === "" ? "—" : Number(entry.result)===0 ? "=" : Number(entry.result)>0 ? `+${entry.result}` : entry.result;
    const score=duplicateScore(entry,activeBoard); const scoreCell=document.createElement("td"); scoreCell.className="score-cell"; scoreCell.textContent=score===null ? (entry.adjustment==="normal" ? "—" : entry.adjustment.toUpperCase()) : score>0 ? `+${score}` : String(score);
    const calculated=calculatedScores.get(key); const nsCalculated=document.createElement("td"); const ewCalculated=document.createElement("td"); nsCalculated.className="calculated-score-cell"; ewCalculated.className="calculated-score-cell";
    const calculatedLabel=(value)=>calculated ? (session.scoring === "imps" ? `${value>0?"+":""}${value.toFixed(1)}` : Number.isInteger(value) ? String(value) : value.toFixed(1)) : "—";
    nsCalculated.textContent=calculatedLabel(calculated?.ns); ewCalculated.textContent=calculatedLabel(calculated?.ew);
    tr.append(pairing,contractCell,resultCell,scoreCell,nsCalculated,ewCalculated); tbody.append(tr);
  });
  const activeRow=rows.find((row)=>`${row.round}-${row.table}`===activeEntryKey); const activeEntry={...defaultEntry(),...(session.results?.[activeBoard]?.[activeEntryKey]||{})}; renderQuickEntry(session,activeRow,activeEntryKey,activeEntry);
}

function resultFieldTitle(session,index) {
  if (session.movement !== "mitchell") return "Overall field";
  return index === 0 ? "North–South" : "East–West";
}

function renderResults() {
  const session=readSession(); const notice=document.querySelector("#results-notice"); const fieldsContainer=document.querySelector("#results-fields"); const summary=document.querySelector("#results-summary"); const exportButton=document.querySelector("#export-results"); const travellerExportButton=document.querySelector("#export-travellers");
  fieldsContainer.replaceChildren(); summary.replaceChildren();
  const colour=session?.masterpointColour||"green";
  document.querySelectorAll("[data-masterpoint-colour]").forEach((button)=>button.classList.toggle("is-selected",button.dataset.masterpointColour===colour));
  const message=!session ? "Prepare a session before calculating results." : !session.assignmentsConfirmedAt ? "Complete and save the player assignments first." : !sessionIsComplete(session) ? "Complete every traveller entry before calculating the final standings." : null;
  notice.classList.toggle("is-hidden",!message); notice.textContent=message||""; exportButton.disabled=Boolean(message); travellerExportButton.disabled=!session||!session.assignmentsConfirmedAt;
  if(!session) { document.querySelector("#results-heading").textContent="Session results"; document.querySelector("#results-description").textContent="Complete the travellers to calculate the final standings."; return; }
  document.querySelector("#results-heading").textContent=`${sessionDisplayName(session)} · Results`;
  document.querySelector("#results-description").textContent=`${session.movement === "howell" ? "Howell" : "Mitchell"} · ${session.tables} tables · ${session.totalBoards} boards · ${session.scoring === "imps" ? "Cross-IMPs" : "Matchpoints"}`;
  if(message) return;
  const fields=sessionStandings(session).map(rankedField); const awards=masterpointAwards(session,fields); const colourName=colour === "red" ? "Red" : "Green";
  [["Scoring",session.scoring === "imps" ? "Cross-IMPs" : "Matchpoints"],["Boards",session.totalBoards],["Masterpoints",colourName],["Pairs",fields.reduce((total,field)=>total+field.length,0)]].forEach(([label,value])=>{const item=document.createElement("div");const small=document.createElement("span");const strong=document.createElement("strong");small.textContent=label;strong.textContent=value;item.append(small,strong);summary.append(item);});
  fields.forEach((field,index)=>{
    const article=document.createElement("article"); article.className="results-field"; const heading=document.createElement("h2"); heading.textContent=resultFieldTitle(session,index);
    const table=document.createElement("table"); table.className="results-table"; const thead=document.createElement("thead"); const header=document.createElement("tr");
    const headers=session.scoring === "imps" ? ["Rank","Pair","Players","IMPs",colourName] : ["Rank","Pair","Players","Matchpoints","Top","Percentage",colourName];
    headers.forEach((label)=>{const th=document.createElement("th");th.textContent=label;header.append(th);}); thead.append(header); const tbody=document.createElement("tbody");
    field.forEach((result)=>{const tr=document.createElement("tr");const values=session.scoring === "imps" ? [result.rank,pairLabelForNumber(session,result.pair),playerNamesForPair(session,result.pair),result.totalIMPs.toFixed(1),awards.get(result.pair)?.toFixed(2)||""] : [result.rank,pairLabelForNumber(session,result.pair),playerNamesForPair(session,result.pair),result.totalMP.toFixed(1),result.totalTop,`${result.score.toFixed(1)}%`,awards.get(result.pair)?.toFixed(2)||""]; values.forEach((value,valueIndex)=>{const td=document.createElement("td");td.textContent=value;if(valueIndex===values.length-1&&value)td.className=`masterpoint-value is-${colour}`;tr.append(td);});tbody.append(tr);});
    table.append(thead,tbody);article.append(heading,table);fieldsContainer.append(article);
  });
  if(!awards.size) { const note=document.createElement("p");note.className="results-note";note.textContent="This session does not meet the minimum table or 12-board requirement for Australian club masterpoints.";fieldsContainer.append(note); }
}

function finalResultsCSV(session) {
  const fields=sessionStandings(session).map(rankedField); const awards=masterpointAwards(session,fields); const colour=(session.masterpointColour||"green") === "red" ? "Red" : "Green"; const lines=[[sessionDisplayName(session)],["BridgeAnt final results"],["Movement",session.movement === "howell" ? "Howell" : "Mitchell"],["Tables",session.tables],["Boards",session.totalBoards],["Scoring",session.scoring === "imps" ? "Cross-IMPs" : "Matchpoints"],["Masterpoints",colour],[]];
  fields.forEach((field,index)=>{if(fields.length>1)lines.push([resultFieldTitle(session,index)]);lines.push(session.scoring === "imps" ? ["Rank","Pair","Players","IMPs",colour] : ["Rank","Pair","Players","Matchpoints","Top","Percentage",colour]);field.forEach((result)=>lines.push(session.scoring === "imps" ? [result.rank,pairLabelForNumber(session,result.pair),playerNamesForPair(session,result.pair),result.totalIMPs.toFixed(1),awards.get(result.pair)?.toFixed(2)||""] : [result.rank,pairLabelForNumber(session,result.pair),playerNamesForPair(session,result.pair),result.totalMP.toFixed(1),result.totalTop,`${result.score.toFixed(1)}%`,awards.get(result.pair)?.toFixed(2)||""]));lines.push([]);});
  return lines;
}

function travellerContractText(entry) {
  if (entry.contract === "pass") return "Pass Out";
  if (entry.status === "notplayed" || !entry.level || !entry.suit) return "";
  const suit={ C:"♣️",D:"♢",H:"♡",S:"♠️",NT:"NT" }[entry.suit];
  return `${entry.level}${suit}${entry.doubled ? entry.doubled.toUpperCase() : ""}${entry.declarer ? ` by ${entry.declarer}` : ""}`;
}

function travellerLeadText(entry) {
  if (!entry.leadSuit) return "";
  return `${{ C:"♣️",D:"♢",H:"♡",S:"♠️" }[entry.leadSuit]}${entry.leadRank||""}`;
}

function travellerResultText(entry) {
  if (entry.contract === "pass") return "PO";
  if (entry.status === "notplayed") return "NP";
  if (entry.result === "") return "";
  const value=Number(entry.result); return value===0 ? "=" : value>0 ? `+${value}` : String(value);
}

function travellersCSV(session) {
  const calculatedHeading=session.scoring === "imps" ? "X-IMPs" : "MPs";
  const lines=[[sessionDisplayName(session)],["BridgeAnt travellers"],["Movement",session.movement === "howell" ? "Howell" : "Mitchell"],["Tables",session.tables],["Boards",session.totalBoards],["Scoring",session.scoring === "imps" ? "Cross-IMPs" : "Matchpoints"],[],["Board","Round","Table","NS Pair","NS Players","EW Pair","EW Players","Contract","Lead","Result","Status","NS Score",`NS ${calculatedHeading}`,`EW ${calculatedHeading}`]];
  for(let board=1;board<=session.totalBoards;board+=1) {
    const calculated=boardCalculatedScores(session,board);
    travellerRecords(session,board).forEach((record)=>{
      const boardScore=calculated.get(record.key); const nsScore=record.score===null ? (record.entry.adjustment==="normal" ? "" : record.entry.adjustment.toUpperCase()) : record.score;
      const calculatedText=(value)=>value===undefined ? "" : session.scoring === "imps" ? value.toFixed(1) : Number.isInteger(value) ? value : value.toFixed(1);
      lines.push([board,record.round,record.table,pairLabelForNumber(session,record.ns),playerNamesForPair(session,record.ns),pairLabelForNumber(session,record.ew),playerNamesForPair(session,record.ew),travellerContractText(record.entry),travellerLeadText(record.entry),travellerResultText(record.entry),record.entry.status === "notplayed" ? "Not Played" : record.entry.contract === "pass" ? "Pass Out" : "Played",nsScore,calculatedText(boardScore?.ns),calculatedText(boardScore?.ew)]);
    });
  }
  return lines;
}

function csvCell(value) { const text = String(value); return /[",\n]/.test(text) ? `"${text.replace(/"/g,'""')}"` : text; }
function downloadFile(filename,blob) {
  const link=document.createElement("a"); const url=URL.createObjectURL(blob);
  link.href=url; link.download=filename; link.hidden=true; document.body.append(link); link.click();
  setTimeout(()=>{URL.revokeObjectURL(url);link.remove();},1000);
}
function downloadCSV(filename, lines) { downloadFile(filename,new Blob([lines.map((row) => row.map(csvCell).join(",")).join("\n") + "\n"], { type:"text/csv;charset=utf-8" })); }

function renderAssignmentView() {
  const session = readSession();
  const members = readMembers().sort((a, b) => a.name.localeCompare(b.name));
  const assignments = session?.assignments || {};
  const assignedIds = new Set(Object.values(assignments).flat());
  document.querySelector("#member-count").textContent = `${members.length} player${members.length === 1 ? "" : "s"}`;
  memberList.replaceChildren();
  if (!members.length) {
    const empty = document.createElement("p"); empty.className = "empty-state"; empty.textContent = "No players have been added to this browser yet."; memberList.append(empty);
  }
  for (const member of members) {
    const row = document.createElement("div"); row.className = "member-row";
    const label = document.createElement("label");
    const checkbox = document.createElement("input"); checkbox.type = "checkbox"; checkbox.value = member.id; checkbox.checked = selectedMemberIds.has(member.id); checkbox.disabled = assignedIds.has(member.id) && !selectedMemberIds.has(member.id);
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) {
        if (selectedMemberIds.size >= 2) { checkbox.checked = false; return; }
        selectedMemberIds.add(member.id);
      } else selectedMemberIds.delete(member.id);
      renderAssignmentView();
    });
    const name = document.createElement("span"); name.textContent = member.name;
    if (assignedIds.has(member.id)) { const mark = document.createElement("small"); mark.textContent = "Assigned"; name.append(mark); }
    label.append(checkbox, name);
    const remove = document.createElement("button"); remove.type = "button"; remove.className = "remove-button"; remove.textContent = "Remove"; remove.disabled = assignedIds.has(member.id);
    remove.addEventListener("click", () => { writeMembers(readMembers().filter((item) => item.id !== member.id)); selectedMemberIds.delete(member.id); renderAssignmentView(); });
    row.append(label, remove); memberList.append(row);
  }

  const selectedNames = members.filter((member) => selectedMemberIds.has(member.id)).map((member) => member.name);
  document.querySelector("#selected-strip").textContent = selectedNames.length ? selectedNames.join(" & ") : "Select exactly two available players.";
  pairGrid.replaceChildren();
  if (!session) {
    document.querySelector("#pair-heading").textContent = "Prepare a session first";
    document.querySelector("#assignment-progress").textContent = "Use New Session before assigning players.";
    document.querySelector("#save-assignments").disabled = true;
    return;
  }
  const keys = pairKeysFor(session);
  document.querySelector("#pair-heading").textContent = `${session.movement === "howell" ? "Howell" : "Mitchell"} · ${session.tables} tables`;
  for (const key of keys) {
    const ids = assignments[key] || [];
    const names = ids.map((id) => members.find((member) => member.id === id)?.name).filter(Boolean);
    const card = document.createElement("button"); card.type = "button"; card.className = `pair-card${ids.length === 2 ? " is-assigned" : ""}`;
    const title = document.createElement("strong"); title.textContent = displayPairKey(key);
    const detail = document.createElement("span"); detail.textContent = names.length ? names.join(" & ") : "Unassigned";
    card.append(title, detail);
    card.addEventListener("click", () => {
      const latest = readSession();
      if (ids.length === 2) { delete latest.assignments[key]; saveSession(latest); selectedMemberIds.clear(); renderAssignmentView(); return; }
      if (selectedMemberIds.size !== 2) { document.querySelector("#assignment-message").textContent = "Select exactly two available players before choosing a pair number."; return; }
      latest.assignments = latest.assignments || {}; latest.assignments[key] = [...selectedMemberIds]; saveSession(latest); selectedMemberIds.clear(); renderAssignmentView();
    });
    pairGrid.append(card);
  }
  const completed = keys.filter((key) => (assignments[key] || []).length === 2).length;
  document.querySelector("#assignment-progress").textContent = `${completed} of ${keys.length} partnerships assigned`;
  document.querySelector("#save-assignments").disabled = completed !== keys.length;
  document.querySelector("#assignment-message").textContent = completed === keys.length ? "All partnerships are assigned." : "";
}

function updateHome(session = readSession()) {
  if (!session) {
    document.querySelector("#session-status").textContent = "No browser session prepared";
    document.querySelector("#summary-title").textContent = "Not yet prepared";
    document.querySelector("#summary-copy").textContent = "Choose New Session to set up a duplicate session in this browser.";
    document.querySelector(".stage-chip").textContent = "Prepare Session";
    return;
  }
  const movement = session.movement === "howell" ? "Howell" : "Mitchell";
  const scoring = session.scoring === "imps" ? "IMPs" : "Matchpoints";
  const assigned = Object.values(session.assignments || {}).filter((ids) => ids.length === 2).length;
  const required = pairKeysFor(session).length;
  document.querySelector("#session-status").textContent = `${movement} · ${session.tables} tables · ${session.totalBoards} boards`;
  document.querySelector("#summary-title").textContent = sessionDisplayName(session);
  document.querySelector("#summary-copy").textContent = `${movement} · ${session.tables} tables · ${session.rounds} rounds, ${session.boardsPerRound} boards per round, scored by ${scoring}${session.phantom ? `, with phantom pair #${session.tables * 2}` : ""}. ${assigned} of ${required} partnerships assigned.`;
  document.querySelector(".stage-chip").textContent = "Edit Session";
}

function loadSessionIntoForm(session) {
  if (!session) { form.reset(); sessionNameInput.value=""; rebuildTableOptions(); return; }
  sessionNameInput.value = session.name || "";
  form.elements.movement.value = session.movement;
  rebuildTableOptions(); tablesSelect.value = String(session.tables); updateForm();
  boardsSelect.value = String(session.boardsPerRound); form.elements.scoring.value = session.scoring;
  phantomInput.checked = Boolean(session.phantom); skipInput.checked = Boolean(session.skip); relayInput.checked = Boolean(session.relay); arrowInput.value = session.arrowSwitch || "";
  updateForm();
}

function sessionProgress(session) {
  const required=pairKeysFor(session).length;
  const assigned=Object.values(session.assignments||{}).filter((ids)=>ids.length===2).length;
  if(sessionIsComplete(session)) return { label:"Complete", className:"is-complete" };
  if(assigned===required && required) return { label:"Scoring", className:"is-scoring" };
  if(assigned) return { label:`${assigned} of ${required} pairs`, className:"is-preparing" };
  return { label:"Preparing", className:"is-preparing" };
}

function formatSavedDate(value) {
  if(!value) return "Date unavailable";
  const date=new Date(value); if(Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat(undefined,{dateStyle:"medium",timeStyle:"short"}).format(date);
}

function openLibrarySession(id) {
  const session=readLibrary().find((item)=>item.id===id); if(!session) return;
  localStorage.setItem(storageKey,JSON.stringify(session));
  editingSessionId=session.id; activeBoard=1; activeEntryKey=null;
  loadSessionIntoForm(session); updateHome(session); showView("home");
}

function duplicateLibrarySession(id) {
  const source=readLibrary().find((item)=>item.id===id); if(!source) return;
  const copy=JSON.parse(JSON.stringify(source)); copy.id=makeId(); copy.name=`${sessionDisplayName(source)} Copy`;
  copy.createdAt=new Date().toISOString(); delete copy.updatedAt; saveSession(copy);
  editingSessionId=copy.id; renderLibrary();
  document.querySelector("#library-message").textContent=`${copy.name} was created and is now the current session.`;
}

function deleteLibrarySession(id) {
  const sessions=readLibrary(); const target=sessions.find((item)=>item.id===id); if(!target) return;
  if(!globalThis.confirm(`Delete “${sessionDisplayName(target)}” from this browser? This cannot be undone unless it is in a backup.`)) return;
  const remaining=sessions.filter((item)=>item.id!==id); writeLibrary(remaining);
  if(readSession()?.id===id) {
    const next=[...remaining].sort((a,b)=>String(b.updatedAt||b.savedAt||"").localeCompare(String(a.updatedAt||a.savedAt||"")))[0]||null;
    if(next) localStorage.setItem(storageKey,JSON.stringify(next)); else localStorage.removeItem(storageKey);
    editingSessionId=next?.id||null; updateHome(next);
  }
  renderLibrary();
  document.querySelector("#library-message").textContent=`${sessionDisplayName(target)} was deleted.`;
}

function renderLibrary() {
  const container=document.querySelector("#session-library"); const summary=document.querySelector("#library-summary");
  const sessions=[...readLibrary()].sort((a,b)=>String(b.updatedAt||b.savedAt||"").localeCompare(String(a.updatedAt||a.savedAt||"")));
  const currentId=readSession()?.id; container.replaceChildren();
  summary.textContent=sessions.length ? `${sessions.length} saved session${sessions.length===1?"":"s"} · data stays in this browser unless you download a backup` : "No saved sessions in this browser";
  if(!sessions.length) {
    const empty=document.createElement("div"); empty.className="library-empty";
    empty.innerHTML="<h2>Your session library is empty</h2><p>Create a session or restore a BridgeAnt backup to begin.</p>";
    const button=document.createElement("button"); button.type="button"; button.className="primary-button"; button.textContent="New Session";
    button.addEventListener("click",startNewSession); empty.append(button); container.append(empty); return;
  }
  sessions.forEach((session)=>{
    const progress=sessionProgress(session); const card=document.createElement("article"); card.className=`session-card${session.id===currentId?" is-current":""}`;
    const details=document.createElement("div"); details.className="session-card-main";
    const heading=document.createElement("div"); heading.className="session-card-heading";
    const title=document.createElement("h2"); title.textContent=sessionDisplayName(session);
    const badge=document.createElement("span"); badge.className=`session-state ${progress.className}`; badge.textContent=progress.label; heading.append(title,badge);
    const movement=session.movement==="howell"?"Howell":"Mitchell"; const scoring=session.scoring==="imps"?"IMPs":"Matchpoints";
    const meta=document.createElement("p"); meta.className="session-meta"; meta.textContent=`${movement} · ${session.tables} tables · ${session.totalBoards} boards · ${scoring}`;
    const saved=document.createElement("p"); saved.className="session-saved"; saved.textContent=`Last saved ${formatSavedDate(session.updatedAt||session.savedAt)}${session.id===currentId?" · Current session":""}`;
    details.append(heading,meta,saved);
    const actions=document.createElement("div"); actions.className="session-card-actions";
    [["Open","open"],["Duplicate","duplicate"],["Delete","delete"]].forEach(([label,action])=>{const button=document.createElement("button");button.type="button";button.className=action==="open"?"primary-button":"secondary-button";button.textContent=label;button.addEventListener("click",()=>action==="open"?openLibrarySession(session.id):action==="duplicate"?duplicateLibrarySession(session.id):deleteLibrarySession(session.id));actions.append(button);});
    card.append(details,actions); container.append(card);
  });
}

function startNewSession() {
  editingSessionId=null; loadSessionIntoForm(null); showView("setup"); sessionNameInput.focus();
}

navButtons.forEach((button) => button.addEventListener("click", () => showView(button.dataset.view)));
document.querySelectorAll("[data-new-session]").forEach((button) => button.addEventListener("click", startNewSession));
document.querySelectorAll("[data-edit-session]").forEach((button) => button.addEventListener("click", () => { const session=readSession(); editingSessionId=session?.id||null; loadSessionIntoForm(session); showView("setup"); }));
document.querySelectorAll("[data-cancel]").forEach((button) => button.addEventListener("click", () => showView("home")));
document.querySelectorAll("[data-view-link]").forEach((link) => link.addEventListener("click", (event) => { event.preventDefault(); showView(link.dataset.viewLink); }));
form.addEventListener("change", (event) => {
  if (event.target.name === "movement") rebuildTableOptions();
  else if (event.target === tablesSelect) updateForm();
  else if (event.target === skipInput && skipInput.checked) { relayInput.checked = false; phantomInput.checked = false; updateForm(); }
  else if (event.target === relayInput && relayInput.checked) { skipInput.checked = false; updateForm(); }
  else updateForm();
});
sessionNameInput.addEventListener("input",()=>{document.querySelector("#review-session-name").textContent=sessionNameInput.value.trim()||"Not named";});
form.addEventListener("submit", (event) => {
  event.preventDefault();
  const name=sessionNameInput.value.trim(); const movement = currentMovement(); const tables = Number(tablesSelect.value); const rounds = roundsFor(movement, tables); const arrowSwitch = arrowInput.value ? Number(arrowInput.value) : null;
  if(!name) { document.querySelector("#form-message").textContent="Enter a name for this session before continuing."; sessionNameInput.focus(); return; }
  if (movement === "mitchell" && tables % 2 === 0 && !skipInput.checked && !relayInput.checked) { document.querySelector("#form-message").textContent = "For an even-table Mitchell, choose either Skip or Relay before continuing."; return; }
  if (arrowSwitch && (arrowSwitch < 1 || arrowSwitch > rounds)) { document.querySelector("#form-message").textContent = `Arrow switch must be between rounds 1 and ${rounds}.`; return; }
  const previous = editingSessionId ? readLibrary().find((item)=>item.id===editingSessionId) || readSession() : null; const boardsPerRound=Number(boardsSelect.value);
  const sameShape = previous && previous.movement === movement && previous.tables === tables && previous.boardsPerRound === boardsPerRound && previous.phantom === phantomInput.checked && Boolean(previous.skip) === skipInput.checked && Boolean(previous.relay) === relayInput.checked && (previous.arrowSwitch||null) === arrowSwitch;
  const session = { id:previous?.id||makeId(), createdAt:previous?.createdAt||new Date().toISOString(), name, movement, tables, rounds, boardsPerRound, totalBoards: rounds * boardsPerRound, scoring: currentScoring(), masterpointColour:previous?.masterpointColour||"green", phantom: phantomInput.checked, skip: skipInput.checked, relay: relayInput.checked, arrowSwitch, assignments: sameShape ? (previous.assignments || {}) : {}, results: sameShape ? (previous.results || {}) : {}, assignmentsConfirmedAt:sameShape ? previous.assignmentsConfirmedAt : null };
  saveSession(session); editingSessionId=session.id; updateHome(session); showView("assign");
});

document.querySelector("#member-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const input = document.querySelector("#member-name"); const name = input.value.trim(); const members = readMembers();
  if (!name) return;
  if (members.some((member) => member.name.localeCompare(name, undefined, { sensitivity: "accent" }) === 0)) { document.querySelector("#member-message").textContent = "That player is already in the list."; return; }
  members.push({ id: globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`, name }); writeMembers(members); input.value = ""; document.querySelector("#member-message").textContent = ""; renderAssignmentView(); input.focus();
});
document.querySelector("#clear-selections").addEventListener("click", () => { selectedMemberIds.clear(); renderAssignmentView(); });
document.querySelector("#save-assignments").addEventListener("click", () => { const session = readSession(); if (!session) return; session.assignmentsConfirmedAt = new Date().toISOString(); saveSession(session); updateHome(session); showView("home"); });
document.querySelector("#export-tcards").addEventListener("click", () => {
  const session = readSession(); if (!session || session.movement !== "howell") return;
  const lines = [[`tCards — Howell — ${session.tables} tables`]];
  tableCardData(session).forEach((card, index) => { if (index) lines.push([]); lines.push(["Table","Round","NS","EW","Boards","NS->","EW->"]); card.rows.forEach((row) => lines.push([card.table,row.round,row.ns ?? "—",row.ew ?? "—",boardLabel(row.boards),row.nsNext,row.ewNext])); });
  downloadCSV(`tCards_${session.tables}tables.csv`, lines);
});
document.querySelector("#export-icards").addEventListener("click", () => {
  const session = readSession(); if (!session || session.movement !== "howell") return;
  const lines = [[`iCards — Howell — ${session.tables} tables`]];
  individualCardData(session).forEach((card, index) => { if (index) lines.push([]); lines.push(["Pair","Round","Table","Direction","Opponents","Boards"]); card.rows.forEach((row) => lines.push([card.pair,row.round,row.opponent ? row.table : "Sit-out",row.opponent ? row.direction : "—",row.opponent ?? "—",boardLabel(row.boards)])); });
  downloadCSV(`iCards_${session.tables}tables.csv`, lines);
});
document.querySelector("#previous-board").addEventListener("click", () => { cancelPendingBoardAdvance(); if (activeBoard > 1) { activeBoard -= 1; activeEntryKey=null; renderScoring(); } });
document.querySelector("#next-board").addEventListener("click", () => { cancelPendingBoardAdvance(); const session=readSession(); if (session && activeBoard < session.totalBoards) { activeBoard += 1; activeEntryKey=null; renderScoring(); } });
document.querySelector("#complete-entry").addEventListener("click", () => {
  const session=readSession(); if (!session) return; const incomplete=[];
  for (let board=1;board<=session.totalBoards;board+=1) { const stored=session.results?.[board]||{}; if (!boardRows(session,board).every((row)=>entryComplete(stored[`${row.round}-${row.table}`]||defaultEntry()))) incomplete.push(board); }
  if (!incomplete.length) { showView("results"); return; }
  const notice=document.querySelector("#scoring-notice"); notice.classList.remove("is-hidden"); notice.textContent=`Incomplete boards: ${incomplete.join(", ")}.`;
});
document.querySelectorAll("[data-masterpoint-colour]").forEach((button)=>button.addEventListener("click",()=>{const session=readSession();if(!session)return;session.masterpointColour=button.dataset.masterpointColour;saveSession(session);renderResults();}));
document.querySelector("#export-travellers").addEventListener("click",()=>{const session=readSession();if(!session||!session.assignmentsConfirmedAt)return;downloadCSV(`${safeFilename(sessionDisplayName(session))}_Travellers.csv`,travellersCSV(session));});
document.querySelector("#export-results").addEventListener("click",()=>{const session=readSession();if(!session||!sessionIsComplete(session))return;downloadCSV(`${safeFilename(sessionDisplayName(session))}_Final_Results.csv`,finalResultsCSV(session));});
document.querySelectorAll("[data-print-view]").forEach((button)=>button.addEventListener("click",()=>globalThis.print()));

document.querySelector("#download-backup").addEventListener("click",()=>{
  const backup={format:"BridgeAnt Backup",version:1,exportedAt:new Date().toISOString(),sessions:readLibrary(),members:readMembers()};
  const blob=new Blob([JSON.stringify(backup,null,2)],{type:"application/json;charset=utf-8"});
  downloadFile(`BridgeAnt_Backup_${new Date().toISOString().slice(0,10)}.json`,blob);
});
document.querySelector("#restore-backup").addEventListener("click",()=>document.querySelector("#backup-file").click());
document.querySelector("#backup-file").addEventListener("change",async(event)=>{
  const file=event.target.files?.[0]; if(!file)return;
  const message=document.querySelector("#library-message");
  try {
    const backup=JSON.parse(await file.text());
    if(!["BridgeAnt Backup","FireAnt Web Backup"].includes(backup?.format)||!Array.isArray(backup.sessions)||!Array.isArray(backup.members)) throw new Error("invalid");
    if(!globalThis.confirm(`Restore ${backup.sessions.length} session${backup.sessions.length===1?"":"s"}? This will replace the Library and player list currently stored in this browser.`)) return;
    writeLibrary(backup.sessions); writeMembers(backup.members);
    const latest=[...backup.sessions].sort((a,b)=>String(b.updatedAt||b.savedAt||"").localeCompare(String(a.updatedAt||a.savedAt||"")))[0]||null;
    if(latest)localStorage.setItem(storageKey,JSON.stringify(latest));else localStorage.removeItem(storageKey);
    editingSessionId=latest?.id||null; updateHome(latest); renderLibrary(); message.textContent="Backup restored successfully.";
  } catch { message.textContent="That file is not a valid BridgeAnt backup."; }
  finally { event.target.value=""; }
});

migrateLegacySession();
editingSessionId=readSession()?.id||null;
loadSessionIntoForm(readSession());
updateHome();
