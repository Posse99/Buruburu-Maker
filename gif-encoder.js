const TRANSPARENT_INDEX = 255;
const ALPHA_THRESHOLD = 128;
const dbg = false;

//omggif 
function GifWriter(buf, width, height, opts) {
  this.buf = buf;
  this.width = width;
  this.height = height;
  this.pos = 0;

  const palette = opts.palette;
  const loop = opts.loop;

  this.writeByte = function (b) {
    this.buf[this.pos++] = b & 0xff;
  };

  this.writeShort = function (v) {
    this.writeByte(v & 0xff);
    this.writeByte((v >> 8) & 0xff);
  };

  this.writeString = function (s) {
    for (let i = 0; i < s.length; i++) {
      this.writeByte(s.charCodeAt(i));
    }
  };

  this.writeLzw = function (minCodeSize, pixels) {
    const clearCode = 1 << minCodeSize;
    const eoiCode = clearCode + 1;
    let codeSize = minCodeSize + 1;
    let nextCode = eoiCode + 1;
    const maxCode = 4096;

    const dict = new Map();
    const outBytes = [];
    let bitBuf = 0;
    let bitCount = 0;

    function pushBits(code, size) {
      bitBuf |= code << bitCount;
      bitCount += size;
      while (bitCount >= 8) {
        outBytes.push(bitBuf & 0xff);
        bitBuf >>= 8;
        bitCount -= 8;
      }
    }

    function resetDict() {
      dict.clear();
      codeSize = minCodeSize + 1;
      nextCode = eoiCode + 1;
    }

    resetDict();
    pushBits(clearCode, codeSize);

    let prefix = pixels[0];
    for (let i = 1; i < pixels.length; i++) {
      const k = pixels[i];
      const key = (prefix << 8) | k;

      if (dict.has(key)) {
        prefix = dict.get(key);
      } else {
        pushBits(prefix, codeSize);
        if (nextCode < maxCode) {
          dict.set(key, nextCode++);
          if (nextCode > (1 << codeSize) && codeSize < 12) {
            codeSize++;
          }
        } else {
          pushBits(clearCode, codeSize);
          resetDict();
        }
        prefix = k;
      }
    }

    pushBits(prefix, codeSize);
    pushBits(eoiCode, codeSize);
    if (bitCount > 0) {
      outBytes.push(bitBuf & 0xff);
    }

    this.writeByte(minCodeSize);
    for (let i = 0; i < outBytes.length; i += 255) {
      const len = Math.min(255, outBytes.length - i);
      this.writeByte(len);
      for (let j = 0; j < len; j++) {
        this.writeByte(outBytes[i + j]);
      }
    }
    this.writeByte(0x00);
  };

  this.writeString("GIF89a");
  this.writeShort(width);
  this.writeShort(height);

  let gctSize = 1;
  while ((1 << gctSize) < palette.length && gctSize < 8) {
    gctSize++;
  }
  const tableLen = 1 << gctSize;
  this.writeByte(0x80 | 0x70 | (gctSize - 1));
  this.writeByte(0x00);
  this.writeByte(0x00);

  for (let i = 0; i < tableLen; i++) {
    const rgb = palette[i];
    this.writeByte((rgb >> 16) & 0xff);
    this.writeByte((rgb >> 8) & 0xff);
    this.writeByte(rgb & 0xff);
  }

  if (loop >= 0) {
    this.writeByte(0x21);
    this.writeByte(0xff);
    this.writeByte(0x0b);
    this.writeString("NETSCAPE2.0");
    this.writeByte(0x03);
    this.writeByte(0x01);
    this.writeShort(loop);
    this.writeByte(0x00);
  }

  this.addFrame = function (x, y, w, h, pixels, frameOpts) {
    const delay = frameOpts.delay;
    const hasTransparent = frameOpts.transparent;
    const transparentIndex = frameOpts.transparentIndex;

    this.writeByte(0x21);
    this.writeByte(0xf9);
    this.writeByte(0x04);
    this.writeByte(hasTransparent ? 0x09 : 0x04);
    this.writeShort(delay);
    this.writeByte(hasTransparent ? transparentIndex : 0x00);
    this.writeByte(0x00);

    this.writeByte(0x2c);
    this.writeShort(x);
    this.writeShort(y);
    this.writeShort(w);
    this.writeShort(h);
    this.writeByte(0x00);

    this.writeLzw(8, pixels);
  };

  this.end = function () {
    this.writeByte(0x3b);
    return this.pos;
  };
}

function makeColorBox(colors) {
  let rMin = 255, rMax = 0;
  let gMin = 255, gMax = 0;
  let bMin = 255, bMax = 0;

  for (let i = 0; i < colors.length; i++) {
    const c = colors[i];
    if (c[0] < rMin) rMin = c[0];
    if (c[0] > rMax) rMax = c[0];
    if (c[1] < gMin) gMin = c[1];
    if (c[1] > gMax) gMax = c[1];
    if (c[2] < bMin) bMin = c[2];
    if (c[2] > bMax) bMax = c[2];
  }

  return {
    colors: colors,
    rSpan: rMax - rMin,
    gSpan: gMax - gMin,
    bSpan: bMax - bMin
  };
}

function getWidestChannel(box) {
  if (box.rSpan >= box.gSpan && box.rSpan >= box.bSpan) return 0;
  if (box.gSpan >= box.bSpan) return 1;
  return 2;
}

function getBoxAverageColor(box) {
  let rSum = 0, gSum = 0, bSum = 0;
  for (let i = 0; i < box.colors.length; i++) {
    rSum += box.colors[i][0];
    gSum += box.colors[i][1];
    bSum += box.colors[i][2];
  }
  const n = box.colors.length;
  return [Math.round(rSum / n), Math.round(gSum / n), Math.round(bSum / n)];
}

function buildAdaptivePalette(framesData, maxColors) {
  const samples = [];
  const totalPixelsPerFrame = framesData[0].width * framesData[0].height;
  const step = Math.max(1, Math.floor(totalPixelsPerFrame / 12000));

  for (let f = 0; f < framesData.length; f++) {
    const data = framesData[f].data;
    for (let i = 0; i < data.length; i += 4 * step) {
      if (data[i + 3] < ALPHA_THRESHOLD) continue;
      samples.push([data[i], data[i + 1], data[i + 2]]);
    }
  }

  const boxes = [makeColorBox(samples)];

  while (boxes.length < maxColors) {
    let bestIdx = -1;
    let maxSpan = -1;

    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i];
      if (box.colors.length < 2) continue;
      const span = Math.max(box.rSpan, box.gSpan, box.bSpan);
      if (span > maxSpan) {
        maxSpan = span;
        bestIdx = i;
      }
    }

    if (bestIdx === -1) break;

    const target = boxes[bestIdx];
    const ch = getWidestChannel(target);
    target.colors.sort(function (a, b) {
      return a[ch] - b[ch];
    });

    const mid = Math.floor(target.colors.length / 2);
    const leftBox = makeColorBox(target.colors.slice(0, mid));
    const rightBox = makeColorBox(target.colors.slice(mid));
    boxes.splice(bestIdx, 1, leftBox, rightBox);
  }

  const palette = [];
  for (let i = 0; i < boxes.length; i++) {
    palette.push(getBoxAverageColor(boxes[i]));
  }
  while (palette.length < 255) {
    palette.push([0, 0, 0]);
  }           // transparent
  palette.push([0, 0, 0]);
  return palette.slice(0, 256);
}

function findNearestPaletteIndex(r, g, b, palette, cache) {
  const cr = Math.max(0, Math.min(255, Math.round(r)));
  const cg = Math.max(0, Math.min(255, Math.round(g)));
  const cb = Math.max(0, Math.min(255, Math.round(b)));
  const key = (cr << 16) | (cg << 8) | cb;

  if (cache.has(key)) return cache.get(key);

  let bestIdx = 0;
  let bestDist = Infinity;

  for (let i = 0; i < TRANSPARENT_INDEX; i++) {
    const dr = cr - palette[i][0];
    const dg = cg - palette[i][1];
    const db = cb - palette[i][2];
    const dist = dr * dr * 0.299 + dg * dg * 0.587 + db * db * 0.114;

    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
      if (dist === 0) break;
    }
  }

  cache.set(key, bestIdx);
  return bestIdx;
}

function applyDitherError(work, width, height, x, y, errR, errG, errB, weight) {
  if (x < 0 || x >= width || y < 0 || y >= height) return;
  const idx = (y * width + x) * 4;
  if (work[idx + 3] < ALPHA_THRESHOLD) return;
  work[idx] += errR * weight;
  work[idx + 1] += errG * weight;
  work[idx + 2] += errB * weight;
}

function encodeGif(framesData, width, height, delayCentiseconds) {
  const palette = buildAdaptivePalette(framesData, 255);
  const packedPalette = [];
  for (let i = 0; i < 256; i++) {
    packedPalette.push((palette[i][0] << 16) | (palette[i][1] << 8) | palette[i][2]);
  }

  const buf = new Uint8Array(width * height * framesData.length + 65536);
  const writer = new GifWriter(buf, width, height, {
    palette: packedPalette,
    loop: 0
  });

  const colorCache = new Map();
  const indices = new Uint8Array(width * height);

  for (let f = 0; f < framesData.length; f++) {
    const work = new Float32Array(framesData[f].data.length);
    for (let i = 0; i < framesData[f].data.length; i++) {
      work[i] = framesData[f].data[i];
    }

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const base = (y * width + x) * 4;
        const pixelIdx = y * width + x;

        if (work[base + 3] < ALPHA_THRESHOLD) {
          indices[pixelIdx] = TRANSPARENT_INDEX;
          continue;
        }

        const oldR = work[base];
        const oldG = work[base + 1];
        const oldB = work[base + 2];

        const palIdx = findNearestPaletteIndex(oldR, oldG, oldB, palette, colorCache);
        indices[pixelIdx] = palIdx;

        const errR = oldR - palette[palIdx][0];
        const errG = oldG - palette[palIdx][1];
        const errB = oldB - palette[palIdx][2];

        applyDitherError(work, width, height, x + 1, y, errR, errG, errB, 7 / 16);
        applyDitherError(work, width, height, x - 1, y + 1, errR, errG, errB, 3 / 16);
        applyDitherError(work, width, height, x, y + 1, errR, errG, errB, 5 / 16);
        applyDitherError(work, width, height, x + 1, y + 1, errR, errG, errB, 1 / 16);
      }
    }

    writer.addFrame(0, 0, width, height, indices, {
      delay: delayCentiseconds,
      transparent: true,
      transparentIndex: TRANSPARENT_INDEX
    });
  }

  const endPos = writer.end();
  return new Blob([buf.subarray(0, endPos)], { type: "image/gif" });
}
