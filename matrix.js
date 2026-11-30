"use strict";

const practice = {
  bank: "v2",
  id: null,
  choice: null,
  request: null,
};
const element = id => document.getElementById(id);
const apiBase = (window.EXAM_API_BASE || location.origin).replace(/\/$/, "") + "/api/matrix-bank/";

async function requestItem(path, signal, body) {
  const options = {signal, cache: "no-store", credentials: "omit"};
  if (body !== undefined) {
    options.method = "POST";
    options.headers = {"Content-Type": "application/json"};
    options.body = JSON.stringify(body);
  }
  const response = await fetch(apiBase + practice.bank + "/" + path, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "The matrix service could not complete this request.");
  return data;
}

function displayError(error, retry) {
  const box = element("load-error");
  const message = error instanceof TypeError ? "Could not reach the matrix service. Check your connection." : error.message;
  box.replaceChildren(el("p", message), btn("Try again", "text-button", retry));
}

function itemURL(id) {
  const url = new URL(location.href);
  url.searchParams.set("bank", practice.bank);
  url.searchParams.set("id", String(id));
  url.hash = "";
  return url.href;
}

async function loadMatrix(requestedID, push = false) {
  practice.request?.abort();
  const controller = new AbortController();
  practice.request = controller;
  practice.id = null;
  practice.choice = null;
  element("diagram-card").setAttribute("aria-busy", "true");
  element("diagram").replaceChildren(el("p", "Loading matrix…", "note"));
  element("prompt").textContent = "";
  element("choices").replaceChildren();
  element("practice-answer").hidden = true;
  element("check-answer").disabled = true;
  element("item-address").hidden = true;
  element("copy-item").hidden = true;
  element("draw-another").disabled = true;
  element("feedback").replaceChildren();
  element("copy-status").textContent = "";
  element("load-error").replaceChildren();

  try {
    if (!["v1", "v2"].includes(practice.bank)) throw new Error("Unknown matrix bank.");
    if (requestedID !== null && !/^(0|[1-9]\d{0,15})$/.test(requestedID)) {
      throw new Error("This link needs a numeric item ID. Draw another item to start.");
    }
    const data = await requestItem(requestedID ?? "random", controller.signal);
    if (controller.signal.aborted) return;
    if (!Number.isSafeInteger(data.id) || data.id < 0 || !Number.isSafeInteger(data.capacity) ||
        data.id >= data.capacity || !Array.isArray(data.item?.options) || data.item.options.length !== 5) {
      throw new Error("The matrix service returned an incomplete item.");
    }
    const drawing = safeDrawing(data.item.svg);
    const url = itemURL(data.id);
    if (push && url !== location.href) history.pushState(null, "", url);
    else history.replaceState(null, "", url);
    practice.id = data.id;
    element("diagram").replaceChildren(drawing);
    element("bank-capacity").textContent = data.capacity.toLocaleString("en-US");
    const address = element("item-address");
    address.href = url;
    address.textContent = "#" + data.id;
    address.setAttribute("aria-label", "Permalink for matrix " + data.id);
    address.hidden = false;
    element("copy-item").hidden = false;
    element("prompt").textContent = data.item.prompt;
    element("practice-answer").hidden = false;
    responseWidget(data.item, element("choices"), null, "", (value, valid) => {
      practice.choice = valid ? Number(value) : null;
      element("check-answer").disabled = !valid;
    });
  } catch (error) {
    if (controller.signal.aborted) return;
    element("diagram").replaceChildren(el("p", "Matrix unavailable.", "note"));
    displayError(error, () => loadMatrix(requestedID, push));
  } finally {
    if (!controller.signal.aborted) {
      element("diagram-card").setAttribute("aria-busy", "false");
      element("draw-another").disabled = false;
    }
  }
}

async function checkChoice(event) {
  event?.preventDefault();
  if (practice.id === null || practice.choice === null || element("check-answer").disabled) return;
  const controller = practice.request;
  const choice = practice.choice;
  const inputs = [...element("choices").querySelectorAll("input")];
  const check = element("check-answer");
  inputs.forEach(input => { input.disabled = true; });
  check.disabled = true;
  element("load-error").replaceChildren();
  element("feedback").replaceChildren(el("p", "Checking answer…", "note"));
  try {
    const result = await requestItem(practice.id + "/grade", controller.signal, {choice});
    if (controller.signal.aborted) return;
    if (typeof result.correct !== "boolean") throw new Error("The matrix service returned an incomplete score.");
    const box = el("div", "", "feedback" + (result.correct ? "" : " other"));
    box.append(el("strong", result.correct ? "Correct answer" : "Incorrect answer"));
    element("feedback").replaceChildren(box);
  } catch (error) {
    if (controller.signal.aborted) return;
    inputs.forEach(input => { input.disabled = false; });
    check.disabled = false;
    element("feedback").replaceChildren();
    displayError(error, checkChoice);
  }
}

element("practice-answer").addEventListener("submit", checkChoice);
element("draw-another").addEventListener("click", () => loadMatrix(null, true));
element("copy-item").addEventListener("click", async () => {
  if (practice.id === null) return;
  const url = itemURL(practice.id);
  try {
    await navigator.clipboard.writeText(url);
    element("copy-status").textContent = "Item link copied.";
  } catch {
    element("copy-status").textContent = "Copy this item link: " + url;
  }
});
const openCurrentAddress = () => {
  const params = new URL(location.href).searchParams;
  practice.bank = params.get("bank") ?? (params.has("id") ? "v1" : "v2");
  return loadMatrix(params.get("id"));
};
window.addEventListener("popstate", openCurrentAddress);
openCurrentAddress();
