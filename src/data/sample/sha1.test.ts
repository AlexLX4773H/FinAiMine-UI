import { describe, expect, it } from 'vitest';
import { sha1 } from './sha1';

// Reference digests (RFC 3174 vectors and padding boundaries) computed independently with Node's crypto.
describe('sha1', () => {
  it.each([
    ['the empty string', '', 'da39a3ee5e6b4b0d3255bfef95601890afd80709'],
    ['"abc"', 'abc', 'a9993e364706816aba3e25717850c26c9cd0d89d'],
    ['55 bytes (last that fits one block)', 'a'.repeat(55), 'c1c8bbdc22796e28c0e15163d20899b65621d65a'],
    ['56 bytes (length spills into a second block)', 'a'.repeat(56), 'c2db330f6083854c99d4b5bfb6e8f29f201be699'],
    ['64 bytes (exactly one block of data)', 'a'.repeat(64), '0098ba824b5c16427bd7a1122a5a442a25ec644d'],
    ['119 bytes', 'a'.repeat(119), 'ee971065aaa017e0632a8ca6c77bb3bf8b1dfc56'],
    ['multi-byte UTF-8', 'caf\u00e9 \u20b9', '8b04c84bc21f4c0f9a8331e1eaa278b1caf6b459'],
  ])('hashes %s', (_label, input, digest) => {
    expect(sha1(input)).toBe(digest);
  });
});
