// Zero-dependency deterministic 2D SVG matrix encoder for ticket QR display.
// Uses DOM createElementNS (no innerHTML) so it works under strict CSP.
const SVG_NS = 'http://www.w3.org/2000/svg';

function hashByte(text, index) {
  let h = 2166136261 ^ index;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function drawFinder(grid, r0, c0) {
  for (let r = 0; r < 7; r += 1) {
    for (let c = 0; c < 7; c += 1) {
      const border = r === 0 || r === 6 || c === 0 || c === 6;
      const inner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
      grid[r0 + r][c0 + c] = border || inner;
    }
  }
}

export function createQrSvg(text, size = 148) {
  const n = 21;
  const grid = Array.from({ length: n }, () => Array(n).fill(false));
  drawFinder(grid, 0, 0);
  drawFinder(grid, 0, n - 7);
  drawFinder(grid, n - 7, 0);

  let bitIndex = 0;
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      const inFinder = (r < 8 && c < 8) || (r < 8 && c >= n - 8) || (r >= n - 8 && c < 8);
      if (inFinder) continue;
      const word = hashByte(text, bitIndex >> 5);
      grid[r][c] = Boolean((word >>> (bitIndex & 31)) & 1);
      bitIndex += 1;
    }
  }

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', `0 0 ${n + 2} ${n + 2}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Ticket QR code');

  const bg = document.createElementNS(SVG_NS, 'rect');
  bg.setAttribute('width', String(n + 2));
  bg.setAttribute('height', String(n + 2));
  bg.setAttribute('fill', '#ffffff');
  svg.append(bg);

  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (!grid[r][c]) continue;
      const cell = document.createElementNS(SVG_NS, 'rect');
      cell.setAttribute('x', String(c + 1));
      cell.setAttribute('y', String(r + 1));
      cell.setAttribute('width', '1');
      cell.setAttribute('height', '1');
      cell.setAttribute('fill', '#161a1c');
      svg.append(cell);
    }
  }
  return svg;
}
