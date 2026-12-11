const assert = require('node:assert/strict');

const { TABLE, check } = require('../mmui/services/settingsTable');

// Values of the rows of settingsTable.js for tests that need a value that is not the default.
// (`text` rows have no list of values; their examples are here.)
const TEXT_VALUES = {
    keyboardLanguage: 'LANGS_KB_US_ENGLISH',
    languageId: 'LANGS_DE_GERMAN'
};

const STATE_VALUES = {
    lastAudioSources: ['cd', 'usbaudio', 'fmradio'],
    fmFreq: 99.5,
    amFreq: 1000,
    radioBand: 'AM',
    amAutoMemory: [600, 900],
    cdDisc: 'audioCd',
    usbSockets: { A: true, B: true },
    clockOffsetSeconds: 3600
};

const sameValue = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// A valid value of the row that is not its default (nor, when it has a choice, a value of one of its
// reset variants).
function otherValue(row) {
    if (Object.hasOwn(STATE_VALUES, row.key)) {
        return structuredClone(STATE_VALUES[row.key]);
    }
    if (Object.hasOwn(TEXT_VALUES, row.key)) {
        return TEXT_VALUES[row.key];
    }
    const { kind } = row;
    const candidates =
        kind.type === 'enum'
            ? kind.values
            : [kind.min, kind.max, Math.round((kind.min + kind.max) / 2)];
    const variants = Object.values(row.reset || {});
    const is = (list, candidate) => list.some((v) => sameValue(v, candidate));
    const value =
        candidates.find((c) => !is([row.default, ...variants], c)) ??
        candidates.find((c) => !is([row.default], c));
    assert.notEqual(value, undefined, `no other value for ${row.key}`);
    assert.notEqual(check(row, value), undefined, `${row.key}: ${value} is not valid`);
    return value;
}

const rowOf = (key) => TABLE.find((row) => row.key === key);

module.exports = { TABLE, otherValue, rowOf, sameValue };
