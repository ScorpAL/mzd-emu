// Draws the fake cover images of this folder (abstract shapes, no real artwork): `node make-art.js`.
// Plain PNG files are written with node:zlib only, so no image library is needed. The files are
// committed; this script is only here to show where they came from and to draw them again.

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const SIZE = 256;
const SAMPLES = 2; // 2 x 2 samples per pixel for smooth edges

const mix = (a, b, t) => a.map((value, i) => Math.round(value + (b[i] - value) * t));
const clamp = (t) => Math.max(0, Math.min(1, t));

// Each design maps a point (u, v in 0..1) to a colour.
const DESIGNS = {
    // A sun over a sunset sky.
    'art-sunset': (u, v) => {
        const sky = mix([34, 20, 82], [250, 140, 60], v);
        const d = Math.hypot(u - 0.5, v - 0.62);
        return d < 0.22 ? [255, 226, 130] : sky;
    },
    // Rings, from teal to deep blue.
    'art-rings': (u, v) => {
        const d = Math.hypot(u - 0.5, v - 0.5);
        const ring = Math.floor(d * 14);
        return ring % 2 ? [12, 52, 96] : mix([40, 190, 190], [20, 90, 160], clamp(d * 1.6));
    },
    // Diagonal stripes that fade from magenta to orange.
    'art-stripes': (u, v) => {
        const stripe = Math.floor((u + v) * 9) % 2;
        const base = mix([200, 40, 140], [250, 160, 40], (u + v) / 2);
        return stripe ? base : mix(base, [255, 255, 255], 0.35);
    },
    // A mosaic of square tiles in green and yellow.
    'art-mosaic': (u, v) => {
        const cx = Math.floor(u * 8);
        const cy = Math.floor(v * 8);
        const t = ((cx * 7 + cy * 13 + cx * cy) % 9) / 8;
        return mix([20, 110, 70], [235, 220, 90], t);
    },
    // Two overlapping discs on a dark background.
    'art-discs': (u, v) => {
        const a = Math.hypot(u - 0.4, v - 0.5) < 0.28;
        const b = Math.hypot(u - 0.6, v - 0.5) < 0.28;
        if (a && b) return [250, 250, 250];
        if (a) return [230, 70, 80];
        if (b) return [70, 120, 240];
        return mix([18, 18, 30], [50, 40, 80], v);
    },
    // Sine waves in purple and pink.
    'art-waves': (u, v) => {
        const wave = v * 7 + Math.sin(u * Math.PI * 4) * 0.7;
        return Math.floor(wave) % 2
            ? mix([90, 40, 150], [140, 70, 190], v)
            : mix([240, 120, 190], [250, 190, 220], v);
    }
};

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});

function crc32(buffer) {
    let c = 0xffffffff;
    for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
}

function render(design) {
    const rows = [];
    for (let y = 0; y < SIZE; y++) {
        const row = Buffer.alloc(1 + SIZE * 3); // filter byte 0, then RGB
        for (let x = 0; x < SIZE; x++) {
            const sum = [0, 0, 0];
            for (let sy = 0; sy < SAMPLES; sy++) {
                for (let sx = 0; sx < SAMPLES; sx++) {
                    const color = design(
                        (x + (sx + 0.5) / SAMPLES) / SIZE,
                        (y + (sy + 0.5) / SAMPLES) / SIZE
                    );
                    color.forEach((value, i) => (sum[i] += value));
                }
            }
            sum.forEach((value, i) => (row[1 + x * 3 + i] = Math.round(value / SAMPLES ** 2)));
        }
        rows.push(row);
    }
    const header = Buffer.alloc(13);
    header.writeUInt32BE(SIZE, 0);
    header.writeUInt32BE(SIZE, 4);
    header.set([8, 2, 0, 0, 0], 8); // 8 bit, RGB, deflate, no filter, no interlace
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', header),
        chunk('IDAT', zlib.deflateSync(Buffer.concat(rows), { level: 9 })),
        chunk('IEND', Buffer.alloc(0))
    ]);
}

for (const [name, design] of Object.entries(DESIGNS)) {
    fs.writeFileSync(path.join(__dirname, `${name}.png`), render(design));
}
