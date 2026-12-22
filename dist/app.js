const storageKey = "fireant-web-session-v1";
const membersKey = "fireant-web-members-v1";
const navButtons = [...document.querySelectorAll(".nav-button")];
const panels = [...document.querySelectorAll("[data-view-panel]")];
const form = document.querySelector("#session-form");
const tablesSelect = document.querySelector("#tables");
const boardsSelect = document.querySelector("#boards-per-round");
const phantomInput = document.querySelector("#phantom");
const skipInput = document.querySelector("#skip");
const relayInput = document.querySelector("#relay");
const arrowInput = document.querySelector("#arrow-switch");
const memberList = document.querySelector("#member-list");
const pairGrid = document.querySelector("#pair-grid");
let selectedMemberIds = new Set();

function currentMovement() { return form.elements.movement.value; }
function currentScoring() { return form.elements.scoring.value; }
function roundsFor(movement, tables) { return movement === "howell" ? tables * 2 - 1 : tables; }

function showView(name) {
  const panelName = ["home", "setup", "assign"].includes(name) ? name : "placeholder";
  panels.forEach((panel) => panel.classList.toggle("is-visible", panel.dataset.viewPanel === panelName));
  navButtons.forEach((button) => button.classList.toggle("is-active", button.dataset.view === name));
  if (panelName === "placeholder") {
    const labels = { tcards: ["Table cards", "Howell table cards will use the confirmed session movement."], icards: ["Individual cards", "Howell individual cards will match the table-card movement."], scoring: ["Enter and score results", "Traveller entry, scoring and results follow in later stages."] };
    const [title, copy] = labels[name] || ["Coming next", "This part of the workflow will be connected later."];
    document.querySelector("#placeholder-title").textContent = title;
    document.querySelector("#placeholder-copy").textContent = copy;
  }
  if (panelName === "assign") renderAssignmentView();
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
  document.querySelector("#review-pairs").textContent = movement === "howell" ? tables * 2 : `${tables} NS + ${tables} EW`;
  const phantomNumber = tables * 2;
  document.querySelector("#review-phantom").textContent = phantomInput.checked ? `Pair #${phantomNumber}` : "None";
  document.querySelector("#phantom-help").textContent = phantomInput.checked ? `Pair #${phantomNumber} will be the phantom.` : "The highest pair number will be the phantom.";
  document.querySelector("#form-message").textContent = "";
}

function readSession() { try { return JSON.parse(localStorage.getItem(storageKey)); } catch { return null; } }
function readMembers() { try { return JSON.parse(localStorage.getItem(membersKey)) || []; } catch { return []; } }
function writeMembers(members) { localStorage.setItem(membersKey, JSON.stringify(members)); }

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
      if (ids.length === 2) { delete latest.assignments[key]; localStorage.setItem(storageKey, JSON.stringify(latest)); selectedMemberIds.clear(); renderAssignmentView(); return; }
      if (selectedMemberIds.size !== 2) { document.querySelector("#assignment-message").textContent = "Select exactly two available players before choosing a pair number."; return; }
      latest.assignments = latest.assignments || {}; latest.assignments[key] = [...selectedMemberIds]; localStorage.setItem(storageKey, JSON.stringify(latest)); selectedMemberIds.clear(); renderAssignmentView();
    });
    pairGrid.append(card);
  }
  const completed = keys.filter((key) => (assignments[key] || []).length === 2).length;
  document.querySelector("#assignment-progress").textContent = `${completed} of ${keys.length} partnerships assigned`;
  document.querySelector("#save-assignments").disabled = completed !== keys.length;
  document.querySelector("#assignment-message").textContent = completed === keys.length ? "All partnerships are assigned." : "";
}

function updateHome(session = readSession()) {
  if (!session) return;
  const movement = session.movement === "howell" ? "Howell" : "Mitchell";
  const scoring = session.scoring === "imps" ? "IMPs" : "Matchpoints";
  const assigned = Object.values(session.assignments || {}).filter((ids) => ids.length === 2).length;
  const required = pairKeysFor(session).length;
  document.querySelector("#session-status").textContent = `${movement} · ${session.tables} tables · ${session.totalBoards} boards`;
  document.querySelector("#summary-title").textContent = `${movement} · ${session.tables} tables`;
  document.querySelector("#summary-copy").textContent = `${session.rounds} rounds, ${session.boardsPerRound} boards per round, scored by ${scoring}${session.phantom ? `, with phantom pair #${session.tables * 2}` : ""}. ${assigned} of ${required} partnerships assigned.`;
  document.querySelector(".stage-chip").textContent = "Edit Session";
}

function loadSessionIntoForm(session) {
  if (!session) { rebuildTableOptions(); return; }
  form.elements.movement.value = session.movement;
  rebuildTableOptions(); tablesSelect.value = String(session.tables); updateForm();
  boardsSelect.value = String(session.boardsPerRound); form.elements.scoring.value = session.scoring;
  phantomInput.checked = Boolean(session.phantom); skipInput.checked = Boolean(session.skip); relayInput.checked = Boolean(session.relay); arrowInput.value = session.arrowSwitch || "";
  updateForm();
}

navButtons.forEach((button) => button.addEventListener("click", () => showView(button.dataset.view)));
document.querySelectorAll("[data-new-session]").forEach((button) => button.addEventListener("click", () => { loadSessionIntoForm(readSession()); showView("setup"); }));
document.querySelectorAll("[data-cancel]").forEach((button) => button.addEventListener("click", () => showView("home")));
document.querySelectorAll("[data-view-link]").forEach((link) => link.addEventListener("click", (event) => { event.preventDefault(); showView(link.dataset.viewLink); }));
form.addEventListener("change", (event) => {
  if (event.target.name === "movement") rebuildTableOptions();
  else if (event.target === tablesSelect) updateForm();
  else if (event.target === skipInput && skipInput.checked) { relayInput.checked = false; phantomInput.checked = false; updateForm(); }
  else if (event.target === relayInput && relayInput.checked) { skipInput.checked = false; updateForm(); }
  else updateForm();
});
form.addEventListener("submit", (event) => {
  event.preventDefault();
  const movement = currentMovement(); const tables = Number(tablesSelect.value); const rounds = roundsFor(movement, tables); const arrowSwitch = arrowInput.value ? Number(arrowInput.value) : null;
  if (movement === "mitchell" && tables % 2 === 0 && !skipInput.checked && !relayInput.checked) { document.querySelector("#form-message").textContent = "For an even-table Mitchell, choose either Skip or Relay before continuing."; return; }
  if (arrowSwitch && (arrowSwitch < 1 || arrowSwitch > rounds)) { document.querySelector("#form-message").textContent = `Arrow switch must be between rounds 1 and ${rounds}.`; return; }
  const previous = readSession();
  const sameShape = previous && previous.movement === movement && previous.tables === tables && previous.phantom === phantomInput.checked;
  const session = { movement, tables, rounds, boardsPerRound: Number(boardsSelect.value), totalBoards: rounds * Number(boardsSelect.value), scoring: currentScoring(), phantom: phantomInput.checked, skip: skipInput.checked, relay: relayInput.checked, arrowSwitch, assignments: sameShape ? (previous.assignments || {}) : {}, savedAt: new Date().toISOString() };
  localStorage.setItem(storageKey, JSON.stringify(session)); updateHome(session); showView("assign");
});

document.querySelector("#member-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const input = document.querySelector("#member-name"); const name = input.value.trim(); const members = readMembers();
  if (!name) return;
  if (members.some((member) => member.name.localeCompare(name, undefined, { sensitivity: "accent" }) === 0)) { document.querySelector("#member-message").textContent = "That player is already in the list."; return; }
  members.push({ id: globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`, name }); writeMembers(members); input.value = ""; document.querySelector("#member-message").textContent = ""; renderAssignmentView(); input.focus();
});
document.querySelector("#clear-selections").addEventListener("click", () => { selectedMemberIds.clear(); renderAssignmentView(); });
document.querySelector("#save-assignments").addEventListener("click", () => { const session = readSession(); if (!session) return; session.assignmentsConfirmedAt = new Date().toISOString(); localStorage.setItem(storageKey, JSON.stringify(session)); updateHome(session); showView("home"); });

loadSessionIntoForm(readSession());
updateHome();
