import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFrostedCellStyle,
  CELL_COLOR_PRESETS,
  clampContextMenuPosition,
  getCellColorHex,
  hexToRgb,
  normalizeCellColor,
} from './cellColors';

test('normalizeCellColor accepts presets and 6-digit hex colors while rejecting invalid input', () => {
  for (const preset of CELL_COLOR_PRESETS) {
    assert.equal(normalizeCellColor(preset.id), preset.id);
    assert.equal(normalizeCellColor(`  ${preset.id.toUpperCase()}  `), preset.id);
  }
  assert.equal(normalizeCellColor('#AABBCC'), '#aabbcc');
  assert.equal(normalizeCellColor(' #10b981 '), '#10b981');
  assert.equal(normalizeCellColor(''), null);
  assert.equal(normalizeCellColor('   '), null);
  assert.equal(normalizeCellColor(null), null);
  assert.equal(normalizeCellColor('#fff'), null);
  assert.equal(normalizeCellColor('red; background: url(x)'), null);
  assert.equal(normalizeCellColor('rgb(255,0,0)'), null);
});

test('hexToRgb and getCellColorHex convert colors accurately', () => {
  assert.deepEqual(hexToRgb('#3b82f6'), [59, 130, 246]);
  assert.equal(hexToRgb('invalid'), null);
  assert.equal(getCellColorHex('rose', 'light'), '#F43F5E');
  assert.equal(getCellColorHex('rose', 'dark'), '#FB7185');
  assert.equal(getCellColorHex('#123456', 'light'), '#123456');
  assert.equal(getCellColorHex('unknown', 'light'), null);
});

test('buildFrostedCellStyle produces semi-transparent frosted glass CSS with safe alpha bounds', () => {
  assert.equal(buildFrostedCellStyle(null, 'light'), undefined);
  assert.equal(buildFrostedCellStyle('invalid', 'dark'), undefined);

  const lightStyle = buildFrostedCellStyle('sky', 'light');
  assert.ok(lightStyle);
  assert.equal(lightStyle.backgroundColor, 'rgba(59, 130, 246, 0.16)');
  assert.match(String(lightStyle.backdropFilter), /blur\(8px\)/);
  assert.match(String(lightStyle.border), /rgba\(59, 130, 246, 0\.3\)/);
  assert.match(String(lightStyle.boxShadow), /inset 0 1px 0/);

  const darkCustomStyle = buildFrostedCellStyle('#facc15', 'dark');
  assert.ok(darkCustomStyle);
  assert.equal(darkCustomStyle.backgroundColor, 'rgba(250, 204, 21, 0.23)');
  assert.match(String(darkCustomStyle.backdropFilter), /blur\(8px\)/);
});

test('clampContextMenuPosition flips and clamps inside viewport bounds', () => {
  // Normal top-left click
  assert.deepEqual(clampContextMenuPosition(120, 140, 220, 180, 1440, 900), {
    left: 120,
    top: 140,
  });

  // Near bottom-right corner flips upward/leftward and stays within margin
  assert.deepEqual(clampContextMenuPosition(1400, 880, 220, 180, 1440, 900), {
    left: 1180,
    top: 700,
  });

  // Small viewport still respects minimum margin
  assert.deepEqual(clampContextMenuPosition(4, 4, 220, 180, 260, 220), {
    left: 12,
    top: 12,
  });
});
