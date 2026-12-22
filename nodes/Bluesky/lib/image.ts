/**
 * Reads pixel dimensions from image headers, so posts can carry a true
 * aspectRatio without an image library. Supports PNG, JPEG, GIF and WebP,
 * the formats Bluesky accepts. Returns undefined for anything else; the
 * aspectRatio field is optional, so an unknown size is simply left out.
 */
export interface ImageSize {
	width: number;
	height: number;
}

export function getImageSize(buf: Buffer): ImageSize | undefined {
	if (buf.length < 24) return undefined;

	// PNG: signature, then IHDR width/height at bytes 16..24
	if (buf.readUInt32BE(0) === 0x89504e47) {
		return valid(buf.readUInt32BE(16), buf.readUInt32BE(20));
	}

	// GIF: "GIF8", little-endian width/height at 6..10
	if (buf.toString('ascii', 0, 4) === 'GIF8') {
		return valid(buf.readUInt16LE(6), buf.readUInt16LE(8));
	}

	// WebP: RIFF....WEBP
	if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
		const chunk = buf.toString('ascii', 12, 16);
		if (chunk === 'VP8 ' && buf.length >= 30) {
			return valid(buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff);
		}
		if (chunk === 'VP8L' && buf.length >= 25) {
			const bits = buf.readUInt32LE(21);
			return valid((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1);
		}
		if (chunk === 'VP8X' && buf.length >= 30) {
			return valid(buf.readUIntLE(24, 3) + 1, buf.readUIntLE(27, 3) + 1);
		}
		return undefined;
	}

	// JPEG: walk the markers to the first start-of-frame
	if (buf[0] === 0xff && buf[1] === 0xd8) {
		let offset = 2;
		while (offset + 9 < buf.length) {
			if (buf[offset] !== 0xff) {
				offset++;
				continue;
			}
			const marker = buf[offset + 1];
			// SOF0..SOF15, except DHT (C4), JPG (C8) and DAC (CC)
			if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
				const size = valid(buf.readUInt16BE(offset + 7), buf.readUInt16BE(offset + 5));
				return applyExifOrientation(buf, size);
			}
			// standalone markers have no length
			if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
				offset += 2;
				continue;
			}
			offset += 2 + buf.readUInt16BE(offset + 2);
		}
	}

	return undefined;
}

function valid(width: number, height: number): ImageSize | undefined {
	return width > 0 && height > 0 ? { width, height } : undefined;
}

/**
 * Phone photos are often stored sideways with an EXIF orientation flag.
 * Orientations 5–8 mean the displayed image is rotated 90°, so swap.
 */
function applyExifOrientation(buf: Buffer, size: ImageSize | undefined): ImageSize | undefined {
	if (!size) return size;
	const orientation = readExifOrientation(buf);
	return orientation && orientation >= 5 && orientation <= 8
		? { width: size.height, height: size.width }
		: size;
}

function readExifOrientation(buf: Buffer): number | undefined {
	let offset = 2;
	while (offset + 4 < buf.length && buf[offset] === 0xff) {
		const marker = buf[offset + 1];
		const length = buf.readUInt16BE(offset + 2);
		if (marker === 0xe1 && buf.toString('ascii', offset + 4, offset + 8) === 'Exif') {
			const tiff = offset + 10;
			if (tiff + 8 > buf.length) return undefined;
			const little = buf.toString('ascii', tiff, tiff + 2) === 'II';
			const u16 = (o: number) => (little ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
			const u32 = (o: number) => (little ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
			const ifd = tiff + u32(tiff + 4);
			if (ifd + 2 > buf.length) return undefined;
			const entries = u16(ifd);
			for (let i = 0; i < entries; i++) {
				const entry = ifd + 2 + i * 12;
				if (entry + 10 > buf.length) return undefined;
				if (u16(entry) === 0x0112) return u16(entry + 8);
			}
			return undefined;
		}
		if (marker === 0xda) return undefined; // start of scan: no more headers
		offset += 2 + length;
	}
	return undefined;
}
