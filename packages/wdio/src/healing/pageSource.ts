/**
 * A small reader for the XML page source Appium returns (`browser.getPageSource()`), and the
 * candidate elements self-healing builds from it. No XML library: the page source is machine-made
 * and well-formed, and only tags and double- or single-quoted attributes matter here.
 *
 * What is collected is structural: identifiers, short visible text, hints, state and bounds. Text
 * a person typed is never taken: an Android `EditText`'s `text` and a password field's content are
 * left out (the `hint` stays), and an iOS element's `value` is never read.
 */
import type { HealingCandidateElement, HealPlatform } from "@igs/mobile-core/healing";

/** One element of the page source, with the element it sits in. */
export interface SourceNode {
  tag: string;
  attrs: Record<string, string>;
  parent: SourceNode | null;
}

/** The longest visible text sent to the healer, in characters. */
export const MAX_TEXT_LENGTH = 80;

const TOKEN =
  /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([A-Za-z_][\w.:$-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
const ATTRIBUTE = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** Decodes the five XML entities and numeric character references. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (whole, body: string) => {
    if (body.startsWith("#x")) return String.fromCodePoint(parseInt(body.slice(2), 16));
    if (body.startsWith("#")) return String.fromCodePoint(parseInt(body.slice(1), 10));
    return ENTITIES[body] ?? whole;
  });
}

/** Every element of the page source, in document order. Malformed input gives what was read. */
export function parsePageSource(xml: string): SourceNode[] {
  const nodes: SourceNode[] = [];
  const stack: SourceNode[] = [];
  for (const match of xml.matchAll(TOKEN)) {
    const [, closing, tag, rawAttrs, selfClosing] = match;
    if (tag === undefined) continue; // a comment, declaration or CDATA
    if (closing === "/") {
      const at = stack.map((n) => n.tag).lastIndexOf(tag);
      if (at !== -1) stack.length = at;
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const a of (rawAttrs ?? "").matchAll(ATTRIBUTE)) {
      attrs[a[1] as string] = decodeEntities((a[2] ?? a[3]) as string);
    }
    const node: SourceNode = { tag, attrs, parent: stack[stack.length - 1] ?? null };
    nodes.push(node);
    if (selfClosing !== "/") stack.push(node);
  }
  return nodes;
}

const clip = (s: string | undefined): string | undefined => {
  const t = (s ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_TEXT_LENGTH);
  return t === "" ? undefined : t;
};

/** `[l,t][r,b]` (Android) as a box, or undefined. */
function androidBox(bounds: string | undefined): HealingCandidateElement["box"] {
  const m = /^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/.exec(bounds ?? "");
  if (!m) return undefined;
  const [l, t, r, b] = [m[1], m[2], m[3], m[4]].map(Number) as [number, number, number, number];
  return { x: l, y: t, width: r - l, height: b - t };
}

const IOS_TAPPABLE = /Button|Cell|Switch|Link|Tab|Key|Toggle|Segmented|Picker|Slider|Stepper/;

/**
 * The healer's view of one element, or null for a container with nothing to identify it by, or
 * an element that is not on screen. `type` is the Android class or the iOS element type.
 */
export function toCandidate(
  node: SourceNode,
  platform: HealPlatform,
): HealingCandidateElement | null {
  const a = node.attrs;
  const parent = node.parent && node.parent.tag !== "hierarchy" ? node.parent.tag : undefined;
  if (platform === "android") {
    if (a.displayed === "false") return null;
    const type = a.class ?? node.tag;
    const typed = /EditText|AutoCompleteTextView/.test(type) || a.password === "true";
    const resourceId = clip(a["resource-id"]);
    const accessibilityId = clip(a["content-desc"]);
    const text = typed ? undefined : clip(a.text);
    const hint = clip(a.hint);
    const clickable = a.clickable === "true";
    if (!resourceId && !accessibilityId && !text && !hint && !clickable) return null;
    return {
      type,
      ...(resourceId ? { resourceId } : {}),
      ...(accessibilityId ? { accessibilityId } : {}),
      ...(text ? { text } : {}),
      ...(hint ? { hint } : {}),
      clickable,
      enabled: a.enabled !== "false",
      ...(a.checkable === "true" ? { checked: a.checked === "true" } : {}),
      ...(parent ? { parent } : {}),
      ...(androidBox(a.bounds) ? { box: androidBox(a.bounds) } : {}),
    };
  }
  if (a.visible === "false") return null;
  const type = a.type ?? node.tag;
  const secure = /SecureTextField/.test(type);
  const accessibilityId = clip(a.name);
  const text = secure ? undefined : clip(a.label);
  const hint = clip(a.placeholderValue);
  const clickable = IOS_TAPPABLE.test(type);
  if (!accessibilityId && !text && !hint && !clickable) return null;
  const box =
    a.x !== undefined && a.width !== undefined
      ? { x: Number(a.x), y: Number(a.y), width: Number(a.width), height: Number(a.height) }
      : undefined;
  return {
    type,
    ...(accessibilityId ? { accessibilityId } : {}),
    ...(text ? { text } : {}),
    ...(hint ? { hint } : {}),
    clickable,
    enabled: a.enabled !== "false",
    ...(parent ? { parent } : {}),
    ...(box && [box.x, box.y, box.width, box.height].every(Number.isFinite) ? { box } : {}),
  };
}
