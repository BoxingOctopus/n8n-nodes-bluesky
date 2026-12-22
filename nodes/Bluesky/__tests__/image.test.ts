import { getImageSize } from '../lib/image';

function png(width: number, height: number): Buffer {
	const buf = Buffer.alloc(33);
	Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
	buf.writeUInt32BE(13, 8);
	buf.write('IHDR', 12, 'ascii');
	buf.writeUInt32BE(width, 16);
	buf.writeUInt32BE(height, 20);
	return buf;
}

function gif(width: number, height: number): Buffer {
	const buf = Buffer.alloc(32);
	buf.write('GIF89a', 0, 'ascii');
	buf.writeUInt16LE(width, 6);
	buf.writeUInt16LE(height, 8);
	return buf;
}

function jpeg(width: number, height: number, orientation?: number): Buffer {
	const parts: Buffer[] = [Buffer.from([0xff, 0xd8])];
	if (orientation) {
		// APP1 Exif, big-endian TIFF, one IFD entry: Orientation (0x0112)
		const tiff = Buffer.alloc(8 + 2 + 12 + 4);
		tiff.write('MM', 0, 'ascii');
		tiff.writeUInt16BE(42, 2);
		tiff.writeUInt32BE(8, 4);
		tiff.writeUInt16BE(1, 8);
		tiff.writeUInt16BE(0x0112, 10);
		tiff.writeUInt16BE(3, 12);
		tiff.writeUInt32BE(1, 14);
		tiff.writeUInt16BE(orientation, 18);
		const body = Buffer.concat([Buffer.from('Exif\0\0', 'binary'), tiff]);
		const header = Buffer.from([0xff, 0xe1, 0, 0]);
		header.writeUInt16BE(body.length + 2, 2);
		parts.push(header, body);
	}
	// APP0 JFIF filler, then SOF0
	parts.push(Buffer.from([0xff, 0xe0, 0x00, 0x04, 0x00, 0x00]));
	const sof = Buffer.from([
		0xff, 0xc0, 0x00, 0x11, 0x08, 0, 0, 0, 0, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0,
	]);
	sof.writeUInt16BE(height, 5);
	sof.writeUInt16BE(width, 7);
	parts.push(sof, Buffer.alloc(16));
	return Buffer.concat(parts);
}

function webpVp8x(width: number, height: number): Buffer {
	const buf = Buffer.alloc(40);
	buf.write('RIFF', 0, 'ascii');
	buf.write('WEBP', 8, 'ascii');
	buf.write('VP8X', 12, 'ascii');
	buf.writeUIntLE(width - 1, 24, 3);
	buf.writeUIntLE(height - 1, 27, 3);
	return buf;
}

describe('getImageSize', () => {
	it('reads PNG', () => expect(getImageSize(png(1200, 630))).toEqual({ width: 1200, height: 630 }));
	it('reads GIF', () => expect(getImageSize(gif(480, 270))).toEqual({ width: 480, height: 270 }));
	it('reads JPEG', () =>
		expect(getImageSize(jpeg(4032, 3024))).toEqual({ width: 4032, height: 3024 }));
	it('reads WebP (VP8X)', () =>
		expect(getImageSize(webpVp8x(1920, 1080))).toEqual({ width: 1920, height: 1080 }));

	it('swaps dimensions for a sideways phone photo', () => {
		expect(getImageSize(jpeg(4032, 3024, 6))).toEqual({ width: 3024, height: 4032 });
		expect(getImageSize(jpeg(4032, 3024, 1))).toEqual({ width: 4032, height: 3024 });
	});

	it('returns undefined for things it does not know', () => {
		expect(getImageSize(Buffer.from('definitely not an image at all'))).toBeUndefined();
		expect(getImageSize(Buffer.alloc(4))).toBeUndefined();
	});
});
