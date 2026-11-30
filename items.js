"use strict";

const svgNS = "http://www.w3.org/2000/svg";
const visualTags = new Set(
  "svg g rect circle ellipse path polygon polyline line text tspan title desc defs pattern clipPath".split(
    " ",
  ),
);
const visualAttrs = new Set(
  "x y x1 y1 x2 y2 cx cy r rx ry width height viewBox preserveAspectRatio d points transform fill stroke stroke-width stroke-linecap stroke-linejoin stroke-dasharray fill-rule opacity text-anchor font-family font-size font-weight dominant-baseline role aria-label data-cancel-position data-coding-position id patternUnits patternTransform clip-path".split(
    " ",
  ),
);

function safeDrawing(markup) {
  const parsed = new DOMParser().parseFromString(
    markup,
    "image/svg+xml",
  ).documentElement;
  if (parsed.localName !== "svg")
    throw new Error("The task diagram could not be displayed.");
  function copy(source) {
    const target = document.createElementNS(svgNS, source.localName);
    for (const { name, value } of source.attributes) {
      if (
        !visualAttrs.has(name) ||
        (/url\(/i.test(value) && !/^url\(#[\w-]+\)$/.test(value))
      )
        continue;
      target.setAttribute(name, value);
    }
    for (const child of source.childNodes) {
      if (child.nodeType === Node.TEXT_NODE)
        target.append(document.createTextNode(child.textContent));
      else if (
        child.nodeType === Node.ELEMENT_NODE &&
        visualTags.has(child.localName)
      )
        target.append(copy(child));
    }
    return target;
  }
  return copy(parsed);
}

function el(tag, text = "", cls = "") {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (cls) element.className = cls;
  return element;
}
function btn(text, cls, click) {
  const b = el("button", text, cls);
  b.type = "button";
  b.addEventListener("click", click);
  return b;
}
function art(markup, parent, cls = "art") {
  const frame = el("div", "", cls);
  frame.append(safeDrawing(markup));
  parent.append(frame);
  if (cls.includes("long")) {
    frame.tabIndex = 0;
    frame.setAttribute("aria-label", "Scrollable task sheet");
  }
  return frame;
}
function chooseInput(area, label, value) {
  const text = el("label", label, "field-label");
  text.htmlFor = "answer-input";
  const field = el("input", "", "input");
  field.id = text.htmlFor;
  field.type = "text";
  field.value = value || "";
  field.autocomplete = "off";
  field.spellcheck = false;
  area.append(text, field);
  return field;
}
function splitValues(value) {
  return String(value || "")
    .trim()
    .split(/[\s,;]+/)
    .filter(Boolean);
}

function responseWidget(item, area, figure, saved, change) {
  const kind =
    item.response_kind ||
    item.interaction ||
    (item.options ? "choice" : "sequence");
  const value = String(saved || "");
  let read, valid;
  const notify = () => change(read(), valid());
  if (kind === "choice" || kind === "multi") {
    const multi = kind === "multi";
    const grid = el("div", "", "options");
    const selected = new Set(splitValues(value));
    if (multi)
      area.append(el("p", "Select " + item.select_count + " options.", "note"));
    const inputs = item.options.map((option, i) => {
      const label = el("label", "", "choice"),
        input = el("input");
      input.type = multi ? "checkbox" : "radio";
      input.name = "answer";
      input.value = String(i + 1);
      input.checked = selected.has(input.value);
      label.append(input, document.createTextNode(String(option)));
      grid.append(label);
      input.addEventListener("change", notify);
      return input;
    });
    area.append(grid);
    read = () =>
      inputs
        .filter((i) => i.checked)
        .map((i) => i.value)
        .join(" ");
    valid = () =>
      inputs.filter((i) => i.checked).length ===
      (multi ? item.select_count : 1);
  } else if (kind === "blocks") {
    const n = item.size,
      turns = splitValues(value);
    const faces = [
      "upper left",
      "upper right",
      "lower right",
      "lower left",
      "white",
      "red",
    ];
    const values = Array.from({ length: n * n }, (_, i) =>
      /^[0-5]$/.test(turns[i]) ? turns[i] : "?",
    );
    area.append(
      el(
        "p",
        "Select a square to place a tile. Select it again to change its face.",
        "note",
      ),
    );
    const outer = el("div", "", "tile-outer"),
      grid = el(
        "div",
        "",
        "tiles" + (item.board_angle === 45 ? " diamond" : ""),
      );
    grid.style.gridTemplateColumns = "repeat(" + n + ", 1fr)";
    outer.append(grid);
    area.append(outer);
    values.forEach((v, i) => {
      const b = btn("", "tile", () => {
        values[i] = String(
          values[i] === "?"
            ? 0
            : (Number(values[i]) + 1) % (item.face_count || 6),
        );
        paint();
        notify();
      });
      function paint() {
        b.dataset.turn = values[i];
        b.textContent = values[i] === "?" ? "+" : "";
        b.setAttribute(
          "aria-label",
          "Row " +
            (Math.floor(i / n) + 1) +
            ", column " +
            ((i % n) + 1) +
            ", " +
            (faces[values[i]] || "empty"),
        );
      }
      paint();
      grid.append(b);
    });
    read = () => values.join(" ");
    valid = () => !values.includes("?");
  } else if (kind === "cancellation") {
    const selected = new Set(splitValues(value));
    const cells = [...figure.querySelectorAll("[data-cancel-position]")];
    const cols = Math.ceil(cells.length / item.row_count);
    const info = el("p", "", "note");
    area.append(info);
    let field;
    if (item.show_position_entry !== false) {
      field = chooseInput(area, "Position numbers", value);
      field.addEventListener("input", () => {
        selected.clear();
        for (const p of splitValues(field.value)) selected.add(p);
        refresh(false);
        notify();
      });
    }
    function refresh(sync = true) {
      info.textContent =
        selected.size +
        (selected.size === 1 ? " position marked" : " positions marked");
      if (field && sync) field.value = [...selected].join(" ");
      cells.forEach((cell) =>
        cell.setAttribute(
          "aria-pressed",
          String(selected.has(cell.dataset.cancelPosition)),
        ),
      );
    }
    for (const [i, cell] of cells.entries()) {
      const toggle = () => {
        const id = cell.dataset.cancelPosition;
        if (selected.has(id)) selected.delete(id);
        else selected.add(id);
        refresh();
        notify();
      };
      cell.setAttribute("tabindex", "0");
      cell.setAttribute("role", "button");
      cell.setAttribute(
        "aria-label",
        "Row " + (Math.floor(i / cols) + 1) + ", column " + ((i % cols) + 1),
      );
      cell.addEventListener("click", toggle);
      cell.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          toggle();
        }
      });
    }
    read = () => [...selected].join(" ");
    valid = () => true;
    refresh();
  } else if (kind === "coding" || kind === "symbol_search") {
    const coding = kind === "coding",
      count = Number(item.response_count || item.row_count);
    const info = el("p", "", "note"),
      palette = el("div", "", "palette");
    const field = chooseInput(
      area,
      coding ? "Glyph labels in order" : "Decisions in row order",
      value,
    );
    field.autocapitalize = "characters";
    area.append(palette, info);
    const glyphs = new Map(
      (item.glyph_palette || []).map((g) => [g.label, g.svg]),
    );
    const boxes = coding
      ? [...figure.querySelectorAll("[data-coding-position]")]
      : [];
    const chars = () =>
      field.value
        .toUpperCase()
        .replace(/[\s,;]+/g, "")
        .split("");
    read = () => chars().join(" ");
    valid = () => {
      const c = chars();
      return (
        c.length > 0 &&
        c.length <= count &&
        c.every(
          (s) => s === "-" || (coding ? glyphs.has(s) : ["Y", "N"].includes(s)),
        )
      );
    };
    function refresh() {
      const c = chars();
      info.textContent =
        c.length >= count
          ? count + " positions entered"
          : (coding ? "Next position " : "Next row ") +
            (c.length + 1) +
            " of " +
            count +
            (coding && item.coding_digits
              ? " · digit " + item.coding_digits[c.length]
              : "");
      boxes.forEach((box, i) => {
        box.setAttribute("stroke", i === c.length ? "#306a49" : "#92a0af");
        if ((box.dataset.value || "") === (c[i] || "")) return;
        box.dataset.value = c[i] || "";
        const prev = box.nextElementSibling;
        if (prev?.classList.contains("entered-glyph")) prev.remove();
        if (glyphs.has(c[i])) {
          const drawing = safeDrawing(glyphs.get(c[i]));
          for (const k of ["x", "y", "width", "height"])
            drawing.setAttribute(k, box.getAttribute(k));
          drawing.classList.add("entered-glyph");
          box.after(drawing);
        }
      });
      notify();
    }
    const append = (c) => {
      if (chars().length < count) {
        field.value = chars().join("") + c;
        refresh();
      }
    };
    const choices = coding ? [...glyphs.keys()] : ["Y", "N"];
    for (const op of choices) {
      const b = btn(
        coding ? op : op === "Y" ? "Y · Match" : "N · No match",
        "",
        () => append(op),
      );
      if (coding) b.prepend(safeDrawing(glyphs.get(op)));
      palette.append(b);
    }
    palette.append(
      btn("Skip position", "", () => append("-")),
      btn("Undo", "", () => {
        field.value = chars().slice(0, -1).join("");
        refresh();
      }),
    );
    field.addEventListener("input", refresh);
    refresh();
  } else {
    const number = kind === "number";
    const field = chooseInput(
      area,
      number ? "Your numerical answer" : "Your answer",
      value,
    );
    if (number) field.inputMode = "decimal";
    read = () => field.value.trim();
    valid = () => Boolean(read());
    field.addEventListener("input", notify);
  }
  notify();
  return { read, valid };
}
