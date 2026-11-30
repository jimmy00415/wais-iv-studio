"use strict";

const $ = (id) => document.getElementById(id);
const storageKey = "cognitive-studio-session-v1";
const audioCache = new Map();
let session = null,
  view = null,
  draft = null,
  memoryMode = "audio",
  context = null;
let version = 0,
  timer = null,
  activeAudio = [],
  interruptMemory = null;

function loadLocal() {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey));
    if (data && /^[\w-]{32}$/.test(data.session)) {
      session = data.session;
      draft = data.draft || null;
      memoryMode = data.memoryMode === "visual" ? "visual" : "audio";
    }
  } catch {
    /* The exam also works without persistent browser storage. */
  }
}
function saveLocal() {
  try {
    if (session)
      localStorage.setItem(
        storageKey,
        JSON.stringify({ session, draft, memoryMode }),
      );
    else localStorage.removeItem(storageKey);
  } catch {
    /* An active session remains available in this tab. */
  }
}
function stopAudio() {
  for (const source of activeAudio) {
    try {
      source.stop();
    } catch {}
  }
  activeAudio = [];
  window.speechSynthesis?.cancel();
}
function resetStage() {
  version++;
  clearInterval(timer);
  timer = null;
  stopAudio();
  interruptMemory = null;
  return version;
}
async function api(path, body) {
  const method = body === undefined ? "GET" : "POST";
  const options = { method, cache: "no-store", credentials: "omit" };
  if (method === "POST") {
    options.headers = { "Content-Type": "application/json" };
    options.body = JSON.stringify(body);
  }
  let reply;
  try {
    reply = await fetch(
      (window.EXAM_API_BASE || location.origin).replace(/\/$/, "") +
        "/api" +
        path,
      options,
    );
  } catch {
    throw new Error(
      "Could not reach the exam server. Check your connection and try again.",
    );
  }
  const data = await reply.json().catch(() => ({}));
  if (!reply.ok) {
    const err = new Error(
      data.error || "The exam server could not complete this request.",
    );
    err.status = reply.status;
    throw err;
  }
  return data;
}
const sessionPath = (action) =>
  "/forms/" + session + (action ? "/" + action : "");

const examples = [
  [
    "block_design",
    "Block design",
    "An original red-and-white square pattern assembled from nine tiles.",
  ],
  [
    "matrix_reasoning",
    "Matrix reasoning",
    "A three-by-three pattern with a missing final cell and response options.",
  ],
  [
    "figure_weights",
    "Figure weights",
    "A set of balanced scales and groups of shapes to compare.",
  ],
  [
    "visual_puzzles",
    "Visual puzzles",
    "An original multicolor target and six colored pieces to compare.",
  ],
];
let sample = 0;
function changeSample(direction) {
  sample = (sample + direction + examples.length) % examples.length;
  const [task, name, alt] = examples[sample];
  $("sample-image").src = "samples/" + task + ".svg";
  $("sample-image").alt = alt;
  $("preview-stage").dataset.sample = task;
  $("sample-index").textContent = "0" + (sample + 1) + " / 0" + examples.length;
  $("sample-name").textContent = name;
}
function savedControls() {
  const box = $("saved");
  box.replaceChildren();
  box.hidden = !session;
  if (session) {
    box.className = "saved-card";
    box.append(
      btn("Resume saved exam →", "text-button", resume),
      btn("Forget session", "text-button", forget),
    );
  }
}
function updateModeSummary() {
  const age = $("age").valueAsNumber;
  const isCore = $("exam-mode").value === "core_assessment";
  const supplements = $("supplements");
  supplements.hidden = !isCore;
  let extraCount = 0, extraScreens = 0, restricted = false;
  for (const input of supplements.querySelectorAll("input")) {
    input.disabled = Boolean(input.dataset.maxAge && age > Number(input.dataset.maxAge));
    if (input.disabled) {
      input.checked = false;
      restricted = true;
    }
    if (input.checked) {
      extraCount++;
      extraScreens += Number(input.dataset.screens);
    }
  }
  $("supplement-age-note").hidden = !restricted;
  let summary = "10 subtests · 212 screens. Scores at the end.";
  if (isCore && extraCount) {
    summary = (10 + extraCount) + " subtests · 212 core screens + " + extraScreens +
      " supplemental. Scores at the end.";
  } else if (!isCore) {
    const coverage = $("age").validity.valid
      ? (age < 70 ? "15 subtests · 313 screens." : "12 subtests · 254 screens.")
      : "All age-eligible subtests.";
    summary = coverage + " Feedback after each response.";
  }
  $("mode-summary").textContent = summary;
}
function forget() {
  if (!window.confirm("Remove the saved exam link from this device?")) return;
  session = view = draft = null;
  saveLocal();
  home();
}
function home() {
  resetStage();
  $("landing").hidden = false;
  $("exam").hidden = true;
  $("exam").replaceChildren();
  $("guide-link").hidden = false;
  $("landing-status").textContent = "";
  $("generate-btn").disabled = false;
  savedControls();
  document.title = "Cognitive Studio · Cognitive exam";
  window.scrollTo(0, 0);
}
function examCard(titleText, eyebrow, sidebar = true) {
  resetStage();
  $("landing").hidden = true;
  $("exam").hidden = false;
  $("guide-link").hidden = true;
  const shell = el("div", "", "exam-shell"),
    main = el("section", "", "work-card"),
    top = el("div", "", "status-top");
  const side = el("aside", "", "exam-side");
  side.setAttribute("aria-label", "Exam progress");
  const index = view?.index || 0,
    total = view?.total || 0;
  side.append(
    el("span", view?.mode === "core_assessment" ? "Core assessment" : "Full practice", "metric-label"),
    el("strong", "Progress"),
    el("small", index + " of " + total + " items saved"),
  );
  const bar = el("div", "", "progress-rail"),
    fill = el("i");
  fill.style.width = (total ? (100 * index) / total : 0) + "%";
  bar.append(fill);
  side.append(bar);
  if (sidebar && view?.subtests) {
    const list = el("ul", "", "section-list");
    view.subtests.forEach((sub) => {
      const row = el("li", sub.name);
      if (sub.task === view.current?.task) row.className = "current";
      list.append(row);
    });
    side.append(list);
  }
  side.append(btn("Back to overview", "text-button", home));
  const label = el("p", eyebrow, "eyebrow");
  top.append(label);
  main.append(top);
  const heading = el("h1", titleText);
  heading.tabIndex = -1;
  main.append(heading);
  shell.append(side, main);
  $("exam").replaceChildren(shell);
  document.title = titleText + " · Cognitive Studio";
  window.scrollTo(0, 0);
  heading.focus({ preventScroll: true });
  return { main, top };
}
function errorScreen(error, retry) {
  const { main } = examCard("Session paused", "Exam session", false);
  main.append(el("p", error.message, "error"));
  const actions = el("div", "", "actions");
  actions.append(
    btn("Try again", "primary", retry),
    btn("Overview", "secondary", home),
  );
  main.append(actions);
}
async function resume() {
  if (!session) return;
  const epoch = resetStage();
  $("landing-status").textContent = "Opening saved exam…";
  try {
    const data = await api(sessionPath());
    if (epoch !== version) return;
    view = data;
    if (draft?.index !== view.index) {
      draft = null;
      saveLocal();
    }
    showNext();
  } catch (e) {
    if (epoch !== version) return;
    if (e.status === 404) {
      session = view = draft = null;
      saveLocal();
      home();
      $("landing-status").textContent = e.message;
    } else errorScreen(e, resume);
  }
}
async function generate(event) {
  event.preventDefault();
  if (!$("age").reportValidity()) return;
  if (
    session &&
    !window.confirm(
      "Generate a new exam and replace the saved exam link on this device?",
    )
  )
    return;
  const epoch = resetStage();
  $("generate-btn").disabled = true;
  $("landing-status").className = "notice";
  $("landing-status").textContent = "Generating your exam…";
  try {
    const settings = {
      age: $("age").valueAsNumber,
      mode: $("exam-mode").value,
    };
    if (settings.mode === "core_assessment") {
      settings.supplemental_subtests = [...$("supplements").querySelectorAll("input:checked:not(:disabled)")]
        .map((input) => input.value);
    }
    const data = await api("/forms", settings);
    if (epoch !== version) return;
    view = data;
    session = data.session;
    draft = null;
    saveLocal();
    showNext();
  } catch (e) {
    if (epoch !== version) return;
    $("landing-status").className = "notice error";
    $("landing-status").textContent = e.message;
    $("generate-btn").disabled = false;
  }
}
function modeSelector(parent) {
  const label = el("label", "Sequence presentation", "field-label"),
    select = el("select");
  label.htmlFor = "memory-mode";
  select.id = label.htmlFor;
  for (const [v, title] of [
    ["audio", "Spoken English"],
    ["visual", "Visual characters"],
  ]) {
    const op = el("option", title);
    op.value = v;
    select.append(op);
  }
  select.value = memoryMode;
  select.addEventListener("change", () => {
    memoryMode = select.value;
    saveLocal();
  });
  parent.append(label, select);
}
function showNext() {
  if (!view.current) {
    results();
    return;
  }
  if (view.revealed) {
    reveal();
    return;
  }
  const p = view.current;
  const { main } = examCard(
    p.subtest,
    "Item " + (view.index + 1) + " of " + view.total,
  );
  const taskNotes = {
    choice: "Choose one answer.",
    number: "Enter a numerical answer.",
    multi: "Select the requested options.",
    blocks: "Recreate the design using the response tiles.",
    sequence: "Memorize a sequence and then enter your answer.",
    symbol_search: "Scan each row for either target symbol.",
    coding: "Use the key to match digits with glyphs.",
    cancellation: "Mark the shapes that match the targets.",
  };
  const prepare = el("div", "", "preflight");
  prepare.append(
    el(
      "p",
      taskNotes[p.response_kind] ||
        "Read the instructions, then enter your answer.",
    ),
  );
  if (p.time_limit_ms)
    prepare.append(
      el(
        "p",
        "Time limit: " +
          p.time_limit_ms / 1000 +
          " seconds. The timer starts when you open this item.",
        "note",
      ),
    );
  if (p.sequence) {
    prepare.append(
      el("p", "The sequence plays once. Keep this tab open.", "note"),
    );
    modeSelector(prepare);
  }
  main.append(prepare);
  const actions = el("div", "", "actions");
  actions.append(
    btn(p.sequence ? "Start sequence" : "Open item", "primary", () => {
      if (p.sequence && memoryMode === "audio") unlockAudio();
      reveal();
    }),
    btn("Skip item", "subtle", () => send("skipped", "")),
  );
  main.append(actions);
}
function unlockAudio() {
  try {
    if (!context)
      context = new (window.AudioContext || window.webkitAudioContext)();
    context.resume().catch(() => {});
  } catch {
    /* Local speech or visual presentation remains available. */
  }
}
async function reveal() {
  const index = view.index,
    current = view.current;
  const { main } = examCard(
    current.subtest,
    "Item " + (index + 1) + " of " + view.total,
  );
  const epoch = version;
  main.append(el("p", "Opening item…", "note"));
  try {
    const data = await api(sessionPath("reveal"), { index });
    if (epoch !== version) return;
    view.revealed = true;
    activeItem(data);
  } catch (e) {
    if (epoch === version) errorScreen(e, e.status === 409 ? resume : reveal);
  }
}
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function audioBuffer(token) {
  const key = String(token).toUpperCase();
  if (!/^[A-Z0-9]$/.test(key)) throw new Error("Unknown audio token");
  if (!audioCache.has(key)) {
    const response = await fetch("audio/" + key + ".mp3");
    if (!response.ok) throw new Error("Audio unavailable");
    audioCache.set(
      key,
      await context.decodeAudioData(await response.arrayBuffer()),
    );
  }
  return audioCache.get(key);
}
function localVoice() {
  const voices =
    window.speechSynthesis
      ?.getVoices()
      .filter((v) => v.localService && /^en\b/i.test(v.lang)) || [];
  return voices.find((v) => v.lang.toLowerCase() === "en-us") || voices[0];
}
async function playSequence(presentation, container, done) {
  const epoch = version,
    tokens = presentation.tokens,
    gap = Number(presentation.interval_ms) || 1000;
  const modeNote = el("p", "", "note"),
    stage = el("div", "Preparing sequence…", "stream");
  stage.setAttribute("aria-live", "off");
  container.append(modeNote, stage);
  let finished = false;
  function finish(message) {
    if (finished || epoch !== version) return;
    finished = true;
    interruptMemory = null;
    stopAudio();
    stage.remove();
    modeNote.remove();
    if (message) container.append(el("p", message, "note"));
    done();
  }
  const live = () => !finished && epoch === version;
  interruptMemory = () =>
    finish(
      "Presentation was interrupted. Enter what you remember or skip this item.",
    );
  if (document.hidden) {
    interruptMemory();
    return;
  }
  let mode = memoryMode;
  if (mode === "audio" && context?.state === "running") {
    try {
      const buffers = await Promise.all(
        [...new Set(tokens)].map(async (t) => [t, await audioBuffer(t)]),
      );
      if (!live()) return;
      const byToken = new Map(buffers),
        start = context.currentTime + 0.22;
      stage.textContent = "Listening…";
      modeNote.textContent = "Spoken English · one character at a time";
      for (const [i, t] of tokens.entries()) {
        const source = context.createBufferSource();
        source.buffer = byToken.get(t);
        source.connect(context.destination);
        source.start(start + (i * gap) / 1000);
        activeAudio.push(source);
      }
      const finalMs =
        (start - context.currentTime) * 1000 +
        (tokens.length - 1) * gap +
        Math.max(gap, byToken.get(tokens.at(-1)).duration * 1000);
      await delay(Math.max(0, finalMs));
      finish();
      return;
    } catch {
      if (!live()) return;
      stopAudio();
    }
  }
  const voice = mode === "audio" ? localVoice() : null;
  if (mode === "audio" && !voice) {
    mode = "visual";
    modeNote.textContent =
      "Audio is unavailable. The sequence will appear as text.";
  } else
    modeNote.textContent = voice
      ? "Recorded audio is unavailable. A local English voice will read the sequence."
      : "Watch the characters, one at a time.";
  stage.textContent = "Ready";
  await delay(voice || memoryMode !== mode ? 1300 : 450);
  const digits = [
    "zero",
    "one",
    "two",
    "three",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
  ];
  for (const token of tokens) {
    if (!live()) return;
    const onset = performance.now();
    if (voice) {
      stage.textContent = "Listening…";
      try {
        await new Promise((resolve, reject) => {
          const u = new SpeechSynthesisUtterance(
            /^\d$/.test(token) ? digits[Number(token)] : token,
          );
          u.voice = voice;
          u.lang = voice.lang;
          const timeout = setTimeout(() => reject(new Error()), 4500);
          u.onend = () => {
            clearTimeout(timeout);
            resolve();
          };
          u.onerror = () => {
            clearTimeout(timeout);
            reject(new Error());
          };
          speechSynthesis.speak(u);
        });
      } catch {
        finish(
          "The local voice was interrupted. Enter what you remember or skip this item.",
        );
        return;
      }
    } else {
      stage.textContent = token;
      await delay(Math.round(gap * 0.7));
      if (!live()) return;
      stage.textContent = "";
    }
    await delay(Math.max(30, gap - (performance.now() - onset)));
  }
  finish();
}
function activeItem(data) {
  const item = data.item,
    index = data.index,
    { main, top } = examCard(
      item.subtest,
      item.domain || "Item " + (index + 1),
    );
  const epoch = version;
  let submitted = false,
    w = null;
  const saved = draft?.index === index ? draft.value : "";
  const text =
    item.presentation && memoryMode === "audio"
      ? item.prompt
          .replace(/^Watch\b/i, "Listen to")
          .replace(/disappears/g, "ends")
      : item.prompt;
  main.append(el("p", text, "prompt"));
  if (item.legend_svg) art(item.legend_svg, main, "legend");
  const fig = item.svg
    ? art(item.svg, main, "art" + (item.long_sheet ? " long" : ""))
    : null;
  const workspace = el("div"),
    controls = el("div", "", "actions"),
    form = el("form");
  form.append(workspace, controls);
  main.append(form);
  const submit = el("button", "Submit answer", "primary");
  submit.type = "submit";
  submit.disabled = true;
  const skip = btn("Skip item", "subtle", () => commit("skipped"));
  const deadline =
    data.remaining_ms == null ? null : performance.now() + data.remaining_ms;
  function commit(status) {
    if (submitted || epoch !== version) return;
    if (deadline !== null && performance.now() >= deadline) status = "timeout";
    if (status === "answered" && !w?.valid()) return;
    submitted = true;
    send(status, status === "skipped" ? "" : w?.read() || "");
  }
  function inputs() {
    controls.append(submit, skip);
    w = responseWidget(item, workspace, fig, saved, (value, valid) => {
      submit.disabled = !valid;
      draft = { index, value };
      saveLocal();
    });
  }
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    commit("answered");
  });
  if (item.presentation && !data.replay && item.presentation.tokens?.length) {
    playSequence(item.presentation, workspace, inputs).catch(() => {
      if (epoch === version) interruptMemory?.();
    });
  } else {
    if (item.presentation && data.replay)
      workspace.append(
        el(
          "p",
          "This sequence was already opened. Enter what you remember or skip it.",
          "note",
        ),
      );
    inputs();
  }
  if (deadline !== null) {
    const clock = el("span", "", "timer");
    clock.setAttribute("role", "timer");
    top.append(clock);
    const tick = () => {
      if (epoch !== version || submitted) return;
      const left = Math.max(
        0,
        Math.ceil((deadline - performance.now()) / 1000),
      );
      clock.textContent =
        Math.floor(left / 60) + ":" + String(left % 60).padStart(2, "0");
      clock.setAttribute("aria-label", left + " seconds remaining");
      clock.classList.toggle("urgent", left < 10);
      if (!left) commit("timeout");
    };
    timer = setInterval(tick, 120);
    tick();
  }
}
function submissionFeedback(data) {
  if (data.mode === "core_assessment") return el("p", "Response recorded.", "note");
  const f = data.feedback;
  const box = el("div", "", "feedback" + (f.correct ? "" : " other"));
  const result =
    f.status === "skipped"
      ? "Item skipped"
      : f.status === "timeout"
        ? "Time expired"
        : f.correct
          ? "Correct answer"
          : f.points > 0
            ? "Partially correct"
            : "Incorrect answer";
  box.append(
    el("strong", result),
    el(
      "p",
      f.points +
        " of " +
        f.possible +
        (f.possible === 1 ? " point earned." : " points earned."),
    ),
  );
  return box;
}
async function send(status, response) {
  const index = view.index,
    prev = view.current;
  const { main } = examCard(
    prev.subtest,
    "Item " + (index + 1) + " of " + view.total,
  );
  const epoch = version;
  main.append(el("p", "Saving response…", "note"));
  try {
    const data = await api(sessionPath("answers"), { index, response, status });
    if (epoch !== version) return;
    view = data;
    draft = null;
    saveLocal();
    const card = examCard(
      prev.subtest,
      "Item " + (index + 1) + " of " + view.total,
    ).main;
    const actions = el("div", "", "actions");
    actions.append(
      btn(view.current ? "Next item →" : "View results →", "primary", showNext),
    );
    card.append(submissionFeedback(data), actions);
  } catch (e) {
    if (epoch === version)
      errorScreen(e, e.status === 409 ? resume : () => send(status, response));
  }
}
async function results() {
  const { main } = examCard("Your results", "Exam complete", false);
  const epoch = version;
  const load = el("p", "Loading scores…", "note");
  main.append(load);
  try {
    const data = await api(sessionPath("result"));
    if (epoch !== version) return;
    load.remove();
    main.append(
      el(
        "p",
        "Your scores are based on the original tasks in this exam. Timed sheets can earn partial points.",
        "note",
      ),
    );
    const metrics = el("div", "", "result-grid");
    const groups = view.mode === "core_assessment" ? data.score_groups : null;
    const pointTotals = groups?.core
      ? [["Core task points", groups.core.points + " / " + groups.core.possible]]
      : [["Task points", data.points + " / " + data.possible]];
    if (groups?.supplemental?.count) {
      metrics.classList.add("with-supplements");
      const extra = groups.supplemental;
      pointTotals.push(["Supplemental task points", extra.points + " / " + extra.possible]);
    }
    for (const [label, value] of [
      ...pointTotals,
      ["Fully correct", data.correct],
      ["Items in exam", data.total],
    ]) {
      const m = el("div", "", "metric");
      m.append(el("strong", String(value)), el("span", label, "metric-label"));
      metrics.append(m);
    }
    main.append(
      metrics,
      el(
        "p",
        data.answered +
          " answered · " +
          data.skipped +
          " skipped · " +
          data.timed_out +
          " timed out",
        "note",
      ),
    );
    const table = el("table", "", "results-table"),
      head = el("thead"),
      labels = el("tr"),
      body = el("tbody");
    for (const t of ["Subtest", "Correct / items", "Points"]) {
      const th = el("th", t);
      th.scope = "col";
      labels.append(th);
    }
    head.append(labels);
    table.append(head, body);
    for (const sub of data.subtests) {
      const row = el("tr"),
        h = el("th", sub.name);
      h.scope = "row";
      row.append(
        h,
        el("td", sub.correct + " / " + sub.count),
        el("td", sub.points + " / " + sub.possible),
      );
      body.append(row);
    }
    const download = btn("Download results", "secondary", () => {
      const u = URL.createObjectURL(
        new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
      );
      const a = el("a");
      a.href = u;
      a.download = "cognitive-results-" + data.form_id + ".json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(u), 1500);
    });
    const actions = el("div", "", "actions");
    actions.append(download, btn("Return to overview", "subtle", home));
    main.append(table, actions);
  } catch (e) {
    if (epoch === version) errorScreen(e, results);
  }
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) interruptMemory?.();
});
$("brand").addEventListener("click", (e) => {
  e.preventDefault();
  home();
});
$("generate-form").addEventListener("submit", generate);
$("exam-mode").addEventListener("change", updateModeSummary);
$("age").addEventListener("input", updateModeSummary);
$("supplements").addEventListener("change", updateModeSummary);
updateModeSummary();
$("next-sample").onclick = () => changeSample(1);
$("prev-sample").onclick = () => changeSample(-1);
$("about-btn").onclick = () => $("about").showModal();
$("close-about").onclick = () => $("about").close();
loadLocal();
savedControls();
const studySession = new URLSearchParams(location.hash.slice(1)).get("session");
if (studySession && /^[\w-]{32}$/.test(studySession)) {
  if (session !== studySession) {
    draft = null;
    memoryMode = "audio";
  }
  session = studySession;
  saveLocal();
  resume();
}
