// The width and height of a PNG, read from the start of its base64 text. The real browser's pictures are
// usually 640 by 480, but the Browser Tester may set a phone-sized window, and a picture drawn with the wrong
// size attributes makes the page jump when it loads. Browser and server safe.

const USUAL = { width: 640, height: 480 };

/** A PNG's own size, or the usual 640 by 480 when the text is not a PNG that can be read. */
export function pngSize(base64: string): { width: number; height: number } {
  try {
    // the first 24 bytes hold the signature, the IHDR chunk's length and name, then width and height
    const head = atob(base64.slice(0, 32));
    if (head.length < 24 || head.slice(1, 4) !== "PNG" || head.slice(12, 16) !== "IHDR")
      return USUAL;
    const number = (at: number) =>
      ((head.charCodeAt(at) << 24) |
        (head.charCodeAt(at + 1) << 16) |
        (head.charCodeAt(at + 2) << 8) |
        head.charCodeAt(at + 3)) >>>
      0;
    const width = number(16);
    const height = number(20);
    return width > 0 && height > 0 && width <= 10_000 && height <= 10_000
      ? { width, height }
      : USUAL;
  } catch {
    return USUAL;
  }
}

/** The tallest a browser picture is drawn on the page. The usual wide picture is 240px tall at its full width. */
export const SHOT_MAX_HEIGHT = 320;

/**
 * What an <img> of a browser picture gets: its real width and height (so its place is kept before it loads), and
 * for a tall, phone-sized picture a narrower max-width, so that it is never drawn taller than SHOT_MAX_HEIGHT.
 */
export function shotAttributes(base64: string): {
  width: number;
  height: number;
  style: { maxWidth: string };
} {
  const { width, height } = pngSize(base64);
  return {
    width,
    height,
    style: { maxWidth: `${Math.round((SHOT_MAX_HEIGHT * width) / height)}px` },
  };
}
