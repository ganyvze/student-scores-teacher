import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildParentQrUrl,
  formatParentCode,
  generateParentCode,
  generateParentCodeCsv,
  generateParentCodeSalt,
  generateQrToken,
  getParentAccessStatus,
  hashParentCode,
  hashQrToken,
  isValidParentAppUrl,
  normalizeParentAppUrl,
  normalizeParentCode,
  PARENT_CODE_CHARSET,
} from './parentCode';
import {
  buildParentQrUrl as backendBuildParentQrUrl,
  hashParentCode as backendHashParentCode,
  hashQrToken as backendHashQrToken,
  normalizeParentCode as backendNormalizeParentCode,
} from '../../functions/api/[[route]]';

test('generateParentCode produces 8 unbiased non-confusing chars formatted as XXXX-XXXX', () => {
  const allowed = new Set(PARENT_CODE_CHARSET.split(''));
  assert.equal(allowed.has('0'), false);
  assert.equal(allowed.has('O'), false);
  assert.equal(allowed.has('1'), false);
  assert.equal(allowed.has('I'), false);

  for (let i = 0; i < 50; i++) {
    const code = generateParentCode();
    assert.match(code, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const raw = code.replace('-', '');
    assert.equal(raw.length, 8);
    for (const ch of raw) {
      assert.equal(allowed.has(ch), true, `Unexpected char: ${ch}`);
    }
  }
});

test('normalizeParentCode and formatParentCode handle spaces, hyphens, and lowercase', () => {
  assert.equal(normalizeParentCode('  k7m9-p2x4  '), 'K7M9P2X4');
  assert.equal(backendNormalizeParentCode('  k7m9-p2x4  '), 'K7M9P2X4');
  assert.equal(formatParentCode('k7m9 p2x4'), 'K7M9-P2X4');
});

test('generateParentCodeSalt and hashParentCode match backend SHA-256 hex digest exactly', async () => {
  const salt = generateParentCodeSalt();
  assert.match(salt, /^[0-9a-f]{32}$/);

  const code = 'K7M9-P2X4';
  const frontendHash = await hashParentCode(salt, code);
  const frontendHashLower = await hashParentCode(salt, 'k7m9p2x4');
  const backendHash = await backendHashParentCode(salt, code);

  assert.match(frontendHash, /^[0-9a-f]{64}$/);
  assert.equal(frontendHash, frontendHashLower);
  assert.equal(frontendHash, backendHash);
});

test('getParentAccessStatus derives unset, enabled, and disabled states correctly', () => {
  assert.equal(getParentAccessStatus({ hasParentCode: false, parentEnabled: true }), 'unset');
  assert.equal(getParentAccessStatus({ hasParentCode: true, parentEnabled: true }), 'enabled');
  assert.equal(getParentAccessStatus({ hasParentCode: true, parentEnabled: false }), 'disabled');
});

test('generateParentCodeCsv outputs UTF-8 BOM, headers, and neutralizes formula injection', () => {
  const csv = generateParentCodeCsv([
    { name: '林思雨', code: 'K7M9-P2X4' },
    { name: '=HYPERLINK("x")', code: 'A2B3-C4D5' },
  ]);
  assert.equal(csv.startsWith('\uFEFF学生姓名,家长端专属访问码'), true);
  assert.match(csv, /林思雨,K7M9-P2X4/);
  assert.match(csv, /'=HYPERLINK/);
});

test('generateQrToken and hashQrToken match backend SHA-256 hex digest exactly', async () => {
  const salt = generateParentCodeSalt();
  for (let i = 0; i < 20; i++) {
    const token = generateQrToken();
    assert.match(token, /^[A-Za-z0-9_-]{32}$/);
    assert.equal(token.includes('='), false);
  }

  const token = generateQrToken();
  const frontendHash = await hashQrToken(salt, token);
  const backendHash = await backendHashQrToken(salt, token);
  assert.match(frontendHash, /^[0-9a-f]{64}$/);
  assert.equal(frontendHash, backendHash);
});

test('parent app URL normalization, validation, and QR URL builder match backend', () => {
  assert.equal(normalizeParentAppUrl('  https://parent.example.com///  '), 'https://parent.example.com');
  assert.equal(isValidParentAppUrl('https://parent.example.com'), true);
  assert.equal(isValidParentAppUrl('http://localhost:8788/'), true);
  assert.equal(isValidParentAppUrl('javascript:alert(1)'), false);
  assert.equal(isValidParentAppUrl('not-a-url'), false);

  const url = buildParentQrUrl('https://parent.example.com///', '12', 'abc_DEF-123');
  const backendUrl = backendBuildParentQrUrl('https://parent.example.com///', 12, 'abc_DEF-123');
  assert.equal(url, 'https://parent.example.com/?sid=12&qt=abc_DEF-123');
  assert.equal(url, backendUrl);
});

