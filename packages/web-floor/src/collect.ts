// The measurement pass, as one function that runs inside the page.
//
// Everything a stylesheet declares is a claim; this returns what the browser actually
// laid out and painted. It is written to be shipped over the wire to a page, so it takes
// one plain argument and closes over nothing — no imports, no module constants.
//
// The browser only measures here. Thresholds that the standard fixes (WCAG 2.5.8's 24px)
// are applied in the page because they need the same numbers the measurement does; the
// wording of a finding is put together outside, where it is testable without a browser.

/** A rectangle in CSS pixels and document coordinates. */
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface LineRow extends Box {
  /** `1:0` — the child node index and the line-box index inside it. Stable across a fix. */
  readonly run: string;
}

export interface RunRow {
  readonly selector: string;
  /** A structural identity: `id` where the page gives one, `:nth-of-type` everywhere else. */
  readonly key: string;
  readonly text: string;
  /** The union of every line this element paints: what the contrast crop covers. */
  readonly box: Box;
  readonly lines: readonly LineRow[];
  /** `[r, g, b, a]` — the declared ink, normalised to sRGB bytes inside the page. */
  readonly ink: readonly [number, number, number, number];
  readonly fontSize: number;
  readonly fontWeight: number;
  /** A pinned element paints over the page and needs its own ground. */
  readonly fixed: boolean;
}

export interface OverlapRow {
  /** `<selector> "<text>"`, ready to quote in a finding. */
  readonly first: string;
  readonly second: string;
  readonly overlapW: number;
  readonly overlapH: number;
}

export interface SmallTargetRow {
  readonly selector: string;
  readonly text: string;
  readonly w: number;
  readonly h: number;
}

export interface RowRow {
  readonly parent: string;
  readonly least: string;
  readonly most: string;
  readonly leastInk: number;
  readonly mostInk: number;
  readonly spread: number;
}

export interface ClippedRow {
  readonly selector: string;
  readonly hidden: number;
  readonly visible: number;
}

export interface LinkRow {
  readonly selector: string;
  /** The attribute as the page wrote it, for the finding to quote. */
  readonly href: string;
  /** The same link resolved against the page's own base: absolute, fragment included. */
  readonly url: string;
}

export interface LayoutData {
  readonly url: string;
  readonly viewportWidth: number;
  readonly scrollWidth: number;
  readonly runs: readonly RunRow[];
  readonly overlaps: readonly OverlapRow[];
  readonly smallTargets: readonly SmallTargetRow[];
  readonly misalignedRows: readonly RowRow[];
  readonly clipped: readonly ClippedRow[];
  readonly links: readonly LinkRow[];
  readonly ids: readonly string[];
  /** Every colour the page declares, as `#rrggbb`, or empty unless it was asked for. */
  readonly colours: readonly string[];
}

export interface CollectSettings {
  /** Whether to gather the page's own palette for the token check. */
  readonly colours: boolean;
}

/** The measurement pass for one page: what the browser actually laid out and painted. */
const COLLECT = (settings: CollectSettings): LayoutData => {
  const documentElement = document.documentElement;
  const viewportWidth = documentElement.clientWidth;
  // A ceiling on the pairwise overlap scan: a pathological page must not hang the run.
  const maxTextRuns = 4000;

  /** An element a reader can actually see: it has paint and it occupies a box. */
  const isShown = (element: Element): boolean => {
    const style = getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) < 0.05) return false;
    const box = element.getBoundingClientRect();
    return box.width > 1 && box.height > 1;
  };

  /**
   * `<tag>.<class>`, plus `:nth-of-type` wherever the page has more than one sibling of
   * that tag: two identical cards are two different cards, and a finding that names the
   * same selector twice has not told anyone where to look.
   */
  const describe = (element: Element): string => {
    const tag = element.tagName.toLowerCase();
    const classes = typeof element.className === "string" && element.className.trim() !== ""
      ? `.${element.className.trim().split(/\s+/).slice(0, 2).join(".")}`
      : "";
    let position = 1;
    let sameTag = 1;
    for (let sibling = element.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
      if (sibling.tagName === element.tagName) position += 1;
    }
    for (let sibling = element.nextElementSibling; sibling; sibling = sibling.nextElementSibling) {
      if (sibling.tagName === element.tagName) sameTag += 1;
    }
    const suffix = position + sameTag > 2 ? `:nth-of-type(${position})` : "";
    return `${tag}${classes}${suffix}`;
  };

  /** An element and up to two of its ancestors: enough to find it, short enough to read. */
  const labelOf = (element: Element): string => {
    const parts = [describe(element)];
    for (let node = element.parentElement; node && node.tagName && node !== document.body && parts.length < 3; node = node.parentElement) {
      parts.unshift(describe(node));
    }
    return parts.join(" > ");
  };

  /**
   * A stable identity for a run of text across two runs of the audit: `id` where the
   * page gives one, `:nth-of-type` everywhere else. Classes are presentation and move.
   */
  const domKey = (element: Element): string => {
    const parts: string[] = [];
    for (let node: Element | null = element; node && node.tagName; node = node.parentElement) {
      if (node.id !== "") {
        parts.unshift(`#${node.id}`);
        break;
      }
      let position = 1;
      for (let sibling = node.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
        if (sibling.tagName === node.tagName) position += 1;
      }
      parts.unshift(`${node.tagName.toLowerCase()}:nth-of-type(${position})`);
      if (node === document.body) break;
    }
    return parts.join(">");
  };

  /** A CSS colour string read through a canvas: the one parser every CSS Color 4 form shares. */
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const toRgba = (value: string): [number, number, number, number] => {
    if (!context) return [0, 0, 0, 255];
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = value;
    context.fillRect(0, 0, 1, 1);
    const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;
    return [red ?? 0, green ?? 0, blue ?? 0, alpha ?? 255];
  };

  /** The text an element paints itself, not what its descendants paint. */
  const ownText = (element: Element): boolean =>
    [...element.childNodes].some((node) => node.nodeType === 3 && (node.textContent ?? "").trim().length > 1);

  const isDecorative = (element: Element): boolean => element.getAttribute("aria-hidden") === "true";

  /** Every line box this element's own text occupies, in document coordinates. */
  const linesOf = (element: Element): LineRow[] => {
    const lines: LineRow[] = [];
    [...element.childNodes].forEach((node, nodeIndex) => {
      if (node.nodeType !== 3 || (node.textContent ?? "").trim().length < 2) return;
      const range = document.createRange();
      range.selectNode(node);
      let lineIndex = 0;
      for (const line of range.getClientRects()) {
        if (line.width > 3 && line.height > 3) {
          lines.push({
            x: line.left + scrollX,
            y: line.top + scrollY,
            w: line.width,
            h: line.height,
            run: `${nodeIndex}:${lineIndex}`,
          });
        }
        lineIndex += 1;
      }
    });
    return lines;
  };

  const walkedElements: Element[] = [document.body, ...document.querySelectorAll("body *")];

  const runs: RunRow[] = [];
  for (const element of walkedElements) {
    if (runs.length >= maxTextRuns) break;
    if (isDecorative(element) || !isShown(element) || !ownText(element)) continue;
    const lines = linesOf(element);
    if (lines.length === 0) continue;
    const style = getComputedStyle(element);
    // SVG glyphs paint with `fill`, not `color`; a paint server names no single colour.
    const svg = element instanceof SVGElement;
    if (svg && !CSS.supports("color", style.fill)) continue;
    let top = Number.POSITIVE_INFINITY;
    let left = Number.POSITIVE_INFINITY;
    let bottom = Number.NEGATIVE_INFINITY;
    let right = Number.NEGATIVE_INFINITY;
    for (const line of lines) {
      top = Math.min(top, line.y);
      left = Math.min(left, line.x);
      bottom = Math.max(bottom, line.y + line.h);
      right = Math.max(right, line.x + line.w);
    }
    let fixed = false;
    for (let node: Element | null = element; node; node = node.parentElement) {
      if (getComputedStyle(node).position === "fixed") fixed = true;
    }
    runs.push({
      selector: labelOf(element),
      key: domKey(element),
      text: (element.textContent ?? "").trim().slice(0, 32),
      box: { x: left, y: top, w: right - left, h: bottom - top },
      lines,
      // `-webkit-text-fill-color` wins over `color` where both are set, and a gradient
      // headline declares its colour nowhere else.
      ink: toRgba(svg ? style.fill : style.webkitTextFillColor || style.color),
      fontSize: Number.parseFloat(style.fontSize),
      fontWeight: Number.parseInt(style.fontWeight, 10) || 400,
      fixed,
    });
  }

  /* overlap ------------------------------------------------------------- */
  // Element boxes overlap constantly and mean nothing: a card's box covers its own
  // children. Glyph rectangles are what a reader sees collide.
  const overlaps: OverlapRow[] = [];
  const seen = new Set<string>();
  for (let first = 0; first < runs.length; first += 1) {
    for (let second = first + 1; second < runs.length; second += 1) {
      const a = runs[first];
      const b = runs[second];
      if (!a || !b) continue;
      // Element identity, not its label: two classless spans share the label and are still
      // two different runs of text, and an element's own lines never collide with itself.
      if (a.key === b.key) continue;
      for (const lineA of a.lines) {
        for (const lineB of b.lines) {
          if (lineA.y > lineB.y + lineB.h || lineB.y > lineA.y + lineA.h) continue;
          const overlapW = Math.min(lineA.x + lineA.w, lineB.x + lineB.w) - Math.max(lineA.x, lineB.x);
          const overlapH = Math.min(lineA.y + lineA.h, lineB.y + lineB.h) - Math.max(lineA.y, lineB.y);
          // Two pixels in both directions: a sub-pixel touch is antialiasing, not a print.
          if (overlapW <= 2 || overlapH <= 2) continue;
          const key = `${a.key}|${b.key}|${Math.round(overlapW)}x${Math.round(overlapH)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          overlaps.push({
            first: `${a.selector} "${a.text.slice(0, 20)}"`,
            second: `${b.selector} "${b.text.slice(0, 20)}"`,
            overlapW: Math.round(overlapW),
            overlapH: Math.round(overlapH),
          });
        }
      }
    }
  }

  /* touch targets ------------------------------------------------------- */
  // WCAG 2.5.8: 24×24, with three exemptions: a target inline in a sentence, an undersized
  // target whose 24px circle reaches no other target, and a native form control whose size
  // the author never declared. An exempt target stays in the pool: a circle still meets it.
  const TARGET_SIZE = 24;
  const INLINE_LEVEL = new Set(["inline", "inline-block", "inline-flex", "inline-grid"]);
  const NATIVE_CONTROLS = new Set(["BUTTON", "INPUT", "SELECT", "TEXTAREA"]);
  const SIZED_PROPERTIES = [
    "width",
    "height",
    "min-width",
    "min-height",
    "padding",
    "padding-top",
    "padding-right",
    "padding-bottom",
    "padding-left",
    "font-size",
  ];

  /** Inline-level, with the block that carries it saying something around it. A control in
   *  a row of controls shares no text with its neighbours and is not in a sentence. */
  const isInSentence = (element: Element): boolean => {
    if (!INLINE_LEVEL.has(getComputedStyle(element).display)) return false;
    let container = element.parentElement;
    while (container && INLINE_LEVEL.has(getComputedStyle(container).display)) container = container.parentElement;
    if (!container) return false;
    return [...container.childNodes].some((node) => node.nodeType === 3 && (node.textContent ?? "").trim().length > 1);
  };

  const declaresSize = (style: CSSStyleDeclaration): boolean =>
    SIZED_PROPERTIES.some((property) => style.getPropertyValue(property) !== "");

  const ruleDeclaresSize = (element: Element, rules: CSSRuleList): boolean => {
    for (const rule of rules) {
      if (rule instanceof CSSStyleRule) {
        try {
          if (element.matches(rule.selectorText) && declaresSize(rule.style)) return true;
        } catch {
          // A selector the browser cannot match here, a pseudo-element say, names no element.
        }
        continue;
      }
      if (rule instanceof CSSMediaRule) {
        if (window.matchMedia(rule.media.mediaText).matches && ruleDeclaresSize(element, rule.cssRules)) return true;
        continue;
      }
      const nested = (rule as CSSGroupingRule).cssRules;
      if (nested !== undefined && ruleDeclaresSize(element, nested)) return true;
    }
    return false;
  };

  /** Whether the author declared any part of this element's size, inline or in a rule that
   *  matches it. A sheet the page cannot read contributes nothing. */
  const authorSized = (element: Element): boolean => {
    if ((element instanceof HTMLElement || element instanceof SVGElement) && declaresSize(element.style)) return true;
    for (const sheet of document.styleSheets) {
      let rules: CSSRuleList;
      try {
        rules = sheet.cssRules;
      } catch {
        continue;
      }
      if (ruleDeclaresSize(element, rules)) return true;
    }
    return false;
  };

  interface TargetRow {
    readonly selector: string;
    readonly text: string;
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
    /** Exempt from being reported, but still a target the spacing test must clear. */
    readonly exempt: boolean;
  }

  const targets: TargetRow[] = [];
  const controls = "a[href],button,summary,[role=button],input,select,textarea,label[for]";
  for (const element of document.querySelectorAll(controls)) {
    if (!isShown(element)) continue;
    const box = element.getBoundingClientRect();
    let left = box.left + scrollX;
    let top = box.top + scrollY;
    let width = box.width;
    let height = box.height;
    let stretched = false;
    // A stretched link owns its positioned ancestor: the ::after covers the card, so
    // the finger target is the card even though the anchor itself is one line of text.
    for (const pseudo of ["::after", "::before"]) {
      const style = getComputedStyle(element, pseudo);
      if (style.content === "none" || style.position !== "absolute") continue;
      if (Number.parseFloat(style.top) !== 0 || Number.parseFloat(style.left) !== 0) continue;
      let ancestor = element.parentElement;
      while (ancestor && getComputedStyle(ancestor).position === "static") ancestor = ancestor.parentElement;
      if (!ancestor) continue;
      stretched = true;
      const ancestorBox = ancestor.getBoundingClientRect();
      if (ancestorBox.width >= width && ancestorBox.height >= height) {
        left = ancestorBox.left + scrollX;
        top = ancestorBox.top + scrollY;
        width = ancestorBox.width;
        height = ancestorBox.height;
      }
    }
    const nativeUnsized = !stretched && NATIVE_CONTROLS.has(element.tagName) && !authorSized(element);
    const exempt = !stretched && (nativeUnsized || isInSentence(element));
    targets.push({
      selector: labelOf(element),
      text: (element.textContent ?? "").trim().slice(0, 32),
      left,
      top,
      width,
      height,
      exempt,
    });
  }

  /** The spacing exemption, from the target's own 24px circle: it must reach no other
   *  target's box and no other undersized target's circle. */
  const hasRoom = (target: TargetRow, other: TargetRow): boolean => {
    const centreX = target.left + target.width / 2;
    const centreY = target.top + target.height / 2;
    if (other.width < TARGET_SIZE || other.height < TARGET_SIZE) {
      const otherX = other.left + other.width / 2;
      const otherY = other.top + other.height / 2;
      if (Math.hypot(centreX - otherX, centreY - otherY) < TARGET_SIZE) return false;
    }
    const nearestX = Math.min(Math.max(centreX, other.left), other.left + other.width);
    const nearestY = Math.min(Math.max(centreY, other.top), other.top + other.height);
    return Math.hypot(centreX - nearestX, centreY - nearestY) >= TARGET_SIZE / 2;
  };

  const smallTargets: SmallTargetRow[] = [];
  for (const target of targets) {
    if (target.exempt) continue;
    if (target.width >= TARGET_SIZE && target.height >= TARGET_SIZE) continue;
    if (targets.every((other) => other === target || hasRoom(target, other))) continue;
    smallTargets.push({
      selector: target.selector,
      text: target.text,
      w: Math.round(target.width * 10) / 10,
      h: Math.round(target.height * 10) / 10,
    });
  }

  /* alignment ----------------------------------------------------------- */
  // The first thing a container paints, measured from its own top edge. When like
  // containers sit in one row, those numbers have to agree or the row reads ragged.
  const firstInkTop = (element: Element, top: number): number | null => {
    let least = Number.POSITIVE_INFINITY;
    const consider = (node: Element): void => {
      const style = getComputedStyle(node);
      if (style.userSelect === "none" || style.pointerEvents === "none") return;
      for (const line of linesOf(node)) least = Math.min(least, line.y);
      if (/^(IMG|SVG|VIDEO|CANVAS|PICTURE)$/.test(node.tagName)) {
        least = Math.min(least, node.getBoundingClientRect().top + scrollY);
      }
    };
    if (!isDecorative(element)) consider(element);
    for (const run of element.querySelectorAll("*")) {
      if (isDecorative(run) || !isShown(run)) continue;
      consider(run);
    }
    return least === Number.POSITIVE_INFINITY ? null : least - top;
  };

  const signature = (element: Element): string =>
    `${element.tagName}|${typeof element.className === "string" ? element.className.trim().split(/\s+/).sort().join(".") : ""}`;

  const misalignedRows: RowRow[] = [];
  for (const parent of walkedElements) {
    if (!isShown(parent)) continue;
    const children = [...parent.children].filter(isShown);
    if (children.length < 2) continue;
    const groups = new Map<string, Element[]>();
    for (const child of children) {
      const key = signature(child);
      const group = groups.get(key) ?? [];
      group.push(child);
      groups.set(key, group);
    }
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      const framed: { element: Element; ink: number; box: DOMRect }[] = [];
      for (const child of group) {
        const style = getComputedStyle(child);
        if (Number.parseFloat(style.paddingTop) < 8 || Number.parseFloat(style.paddingLeft) < 8) continue;
        const box = child.getBoundingClientRect();
        if (box.width < 120 || box.height < 60) continue;
        if (Number.parseFloat(style.borderTopWidth) === 0 && style.backgroundColor === "rgba(0, 0, 0, 0)") continue;
        const ink = firstInkTop(child, box.top + scrollY);
        if (ink === null) continue;
        framed.push({ element: child, ink, box });
      }
      if (framed.length < 2) continue;
      // A row is the set of members whose boxes overlap vertically; a wrapped grid has
      // several of them, and a stacked pair has one per row. Each row is compared alone.
      const rows: { element: Element; ink: number; box: DOMRect }[][] = [];
      for (const member of framed) {
        const row = rows.find((candidate) =>
          candidate.some((other) => member.box.top < other.box.bottom && other.box.top < member.box.bottom),
        );
        if (row === undefined) rows.push([member]);
        else row.push(member);
      }
      for (const row of rows) {
        if (row.length < 2) continue;
        let least = row[0];
        let most = row[0];
        for (const member of row) {
          if (!least || member.ink < least.ink) least = member;
          if (!most || member.ink > most.ink) most = member;
        }
        if (!least || !most) continue;
        const spread = Math.round((most.ink - least.ink) * 10) / 10;
        if (spread <= 1) continue;
        misalignedRows.push({
          parent: labelOf(parent),
          least: labelOf(least.element),
          most: labelOf(most.element),
          leastInk: Math.round(least.ink * 10) / 10,
          mostInk: Math.round(most.ink * 10) / 10,
          spread,
        });
      }
    }
  }

  /* clipped under overflow ------------------------------------------------- */
  // A box that hides its own horizontal overflow and then overflows clips its text, and
  // the page never scrolls sideways, so the 320px check alone would call it clean. An
  // ellipsis is the deliberate version of the same thing and is left alone. Vertical
  // overflow is not measured: a box that crops a picture on purpose is far more common
  // than one that crops a line of text, and a finding nobody trusts is worse than none.
  const clipped: ClippedRow[] = [];
  for (const element of walkedElements) {
    const style = getComputedStyle(element);
    if (style.overflowX !== "hidden" && style.overflowX !== "clip") continue;
    if (!isShown(element) || isDecorative(element)) continue;
    if (style.textOverflow === "ellipsis") continue;
    const hidden = element.scrollWidth - element.clientWidth;
    if (hidden > 1) clipped.push({ selector: labelOf(element), hidden, visible: element.clientWidth });
  }

  /* declared colours ----------------------------------------------------- */
  // Only when a tokens file is configured: the palette the page declares, as the
  // browser resolved it, so a colour outside the tokens can be named exactly.
  const colours: string[] = [];
  if (settings.colours) {
    const seen = new Set<string>();
    const keep = (value: string): void => {
      const [red, green, blue, alpha] = toRgba(value);
      if (alpha === 0) return;
      const hex = `#${[red, green, blue].map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
      if (seen.has(hex)) return;
      seen.add(hex);
      colours.push(hex);
    };
    for (const element of walkedElements) {
      if (isDecorative(element) || !isShown(element)) continue;
      const style = getComputedStyle(element);
      keep(style.color);
      keep(style.backgroundColor);
      keep(style.borderTopColor);
      keep(style.borderRightColor);
      keep(style.borderBottomColor);
      keep(style.borderLeftColor);
    }
  }

  /* links and anchors ----------------------------------------------------- */
  // Only what the browser itself resolved: a fragment is checked against this page,
  // and the caller checks a page link against the pages it was asked to measure.
  const links: LinkRow[] = [];
  for (const element of document.querySelectorAll("a[href], area[href]")) {
    if (isDecorative(element) || !isShown(element)) continue;
    links.push({
      selector: labelOf(element),
      href: element.getAttribute("href") ?? "",
      url: (element as HTMLAnchorElement | HTMLAreaElement).href,
    });
  }
  const ids: string[] = [];
  for (const element of document.querySelectorAll("[id]")) if (element.id !== "") ids.push(element.id);
  for (const anchor of document.querySelectorAll("a[name]")) {
    const name = anchor.getAttribute("name") ?? "";
    if (name !== "") ids.push(name);
  }

  return {
    url: location.href,
    viewportWidth,
    scrollWidth: documentElement.scrollWidth,
    runs,
    overlaps,
    smallTargets,
    misalignedRows,
    clipped,
    links,
    ids,
    colours,
  };
};

/** What the orchestrator hands to `page.evaluate`. */
export const collectLayout = COLLECT;
