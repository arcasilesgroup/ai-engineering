// WCAG contrast arithmetic, in one place, on plain sRGB channel triples.
//
// The ink never comes from here: it is the element's computed `color`, already
// normalised to sRGB bytes inside the page (see collect.ts), because a regex cannot
// read `color(display-p3 …)`, percentages or alpha and a contrast audit must not
// silently reinterpret any of them. What lives here is the part that has exactly one
// correct answer: relative luminance and the ratio between two of them.

/** An sRGB colour as 0-255 channels. Alpha is handled by the caller, by compositing. */
export type Channels = readonly [number, number, number];

/** WCAG 2.x relative luminance: gamma-decode each channel, then weight them. */
export function luminance([red, green, blue]: Channels): number {
  const channel = (value: number): number => {
    const scaled = value / 255;
    return scaled <= 0.039_28 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue);
}

/** The WCAG contrast ratio between two luminances: 1 (identical) to 21 (black on white). */
export function ratio(first: number, second: number): number {
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Paint a colour with alpha over its ground. A translucent ink is read by a person as
 * the blend, not as the declared value, so a contrast measurement that ignores alpha
 * passes text nobody can read.
 */
export function composite(ink: readonly [number, number, number, number], ground: Channels): Channels {
  const alpha = (ink[3] ?? 255) / 255;
  return [
    Math.round(ink[0] * alpha + ground[0] * (1 - alpha)),
    Math.round(ink[1] * alpha + ground[1] * (1 - alpha)),
    Math.round(ink[2] * alpha + ground[2] * (1 - alpha)),
  ];
}

/** `#rrggbb`, for a finding a person reads. */
export function hex([red, green, blue]: Channels): string {
  return `#${[red, green, blue].map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * What the text has to reach. WCAG 1.4.3 asks 4.5:1, or 3:1 for large text; AAA asks
 * 7:1 and 4.5:1. Large is 24px, or 18.66px when bold — the thresholds the spec names.
 */
export function requiredRatio(
  fontSize: number,
  fontWeight: number,
  level: "aa" | "aaa",
): { ratio: number; large: boolean } {
  const large = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
  const floor = level === "aaa" ? (large ? 4.5 : 7) : large ? 3 : 4.5;
  return { ratio: floor, large };
}
