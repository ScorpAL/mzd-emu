const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const settings = require('./settings');
const { createSettings } = require('./settingsStore');
const { TABLE, GROUPS, check, languageFor } = require('./settingsTable');
const { useCleanState } = require('../../testing/state');
const { captureLogs } = require('../../testing/logs');
const vehicleState = require('./vehicleState');

const DATA_DIR = path.join(__dirname, '..', '..', 'data');
const SOURCE = /^(firmware: |EC \d+|log|unknown)/;

const userKeys = TABLE.filter((row) => row.scope === 'user').map((row) => row.key);
const stateKeys = TABLE.filter((row) => row.scope === 'state').map((row) => row.key);

// A fresh directory for the files of one test, removed afterwards.
function useTempDir() {
    const fixture = {};
    beforeEach(() => {
        fixture.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mzd-settings-test-'));
        fixture.userFile = path.join(fixture.dir, 'user.json');
        fixture.stateFile = path.join(fixture.dir, 'state.json');
    });
    afterEach(() => fs.rmSync(fixture.dir, { recursive: true, force: true }));
    fixture.open = (options = {}) =>
        createSettings({ userFile: fixture.userFile, stateFile: fixture.stateFile, ...options });
    fixture.write = (file, content) =>
        fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
    fixture.read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
    return fixture;
}

describe('settings', () => {
    describe('the vehicle', () => {
        it('is no user setting', () => {
            for (const key of ['region', 'vehicleType', 'hudType', 'bose', 'destinationCode']) {
                assert.equal(settings.currentSettings[key], undefined, key);
                assert.equal(settings.DEFAULT_SETTINGS[key], undefined, key);
            }
        });
    });

    describe('the table', () => {
        it('has one row per key and a source for every row', () => {
            assert.equal(new Set(TABLE.map((row) => row.key)).size, TABLE.length);
            for (const row of TABLE) {
                assert.match(row.source, SOURCE, row.key);
            }
        });

        it('has defaults that pass their own validation', () => {
            for (const row of TABLE) {
                assert.deepEqual(check(row, row.default), row.default, row.key);
            }
        });

        it('has reset variants that pass their own validation', () => {
            for (const row of TABLE.filter((entry) => entry.reset)) {
                for (const value of Object.values(row.reset)) {
                    assert.deepEqual(check(row, value), value, row.key);
                }
            }
        });

        it('puts every key in one scope and the groups only on user keys', () => {
            assert.deepEqual([...userKeys, ...stateKeys].sort(), TABLE.map((r) => r.key).sort());
            assert.deepEqual(stateKeys.sort(), [
                'amAutoMemory',
                'amFreq',
                'cdDisc',
                'clockOffsetSeconds',
                'fmFreq',
                'lastAudioSources',
                'radioBand',
                'usbSockets'
            ]);
            for (const row of TABLE) {
                for (const group of row.groups) {
                    assert.ok(Object.hasOwn(GROUPS, group), `${row.key}: ${group}`);
                }
                if (row.scope === 'state') {
                    assert.deepEqual(row.groups, [], row.key);
                }
            }
        });

        it('has the sources the firmware gives for the firmware defaults', () => {
            const sourceOf = (key) => TABLE.find((row) => row.key === key).source;
            assert.match(sourceOf('timeFormat'), /^firmware: .*blm_settings-system\.xml/);
            assert.match(sourceOf('lightingAfs'), /^EC 87/);
            assert.match(sourceOf('autoWiper'), /^unknown/);
        });

        it('makes the settings the defaults, frozen, with every key', () => {
            assert.deepEqual(
                Object.keys(settings.DEFAULT_SETTINGS).sort(),
                TABLE.map((r) => r.key).sort()
            );
            assert.ok(Object.isFrozen(settings.DEFAULT_SETTINGS));
            assert.ok(Object.isFrozen(settings.DEFAULT_SETTINGS.lastAudioSources));
            assert.ok(Object.isFrozen(settings.DEFAULT_SETTINGS.usbSockets));
        });

        it('never shares an object between the defaults and the current settings', () => {
            const { currentSettings, DEFAULT_SETTINGS } = settings;
            assert.notEqual(currentSettings.lastAudioSources, DEFAULT_SETTINGS.lastAudioSources);
            assert.notEqual(currentSettings.usbSockets, DEFAULT_SETTINGS.usbSockets);
            assert.notEqual(currentSettings.amAutoMemory, DEFAULT_SETTINGS.amAutoMemory);
        });

        it('has the firmware defaults of the European image', () => {
            const defaults = settings.DEFAULT_SETTINGS;
            assert.equal(defaults.timeFormat, 'hrs24');
            assert.equal(defaults.temperatureUnit, 'Celsius');
            assert.equal(defaults.distanceUnit, 'Kilometers');
            assert.equal(defaults.gpsSync, 'On');
            assert.equal(defaults.keyboardLanguage, 'LANGS_KB_UK_ENGLISH');
            assert.equal(defaults.languageId, 'LANGS_UK_ENGLISH');
            assert.equal(defaults.timeZoneIndex, 34);
        });

        it('rejects values a row does not allow', () => {
            const row = (key) => TABLE.find((entry) => entry.key === key);
            assert.equal(check(row('timeFormat'), 'hrs13'), undefined);
            assert.equal(check(row('wifiMode'), '1'), undefined);
            assert.equal(check(row('hudHeight'), null), undefined);
            assert.equal(check(row('timeZoneIndex'), 1000), undefined);
            assert.equal(check(row('lastAudioSources'), ['fmradio']), undefined);
            assert.deepEqual(check(row('usbSockets'), { A: 'stick', B: null }), {
                A: true,
                B: false
            });
        });
    });

    describe('the language of the vehicle', () => {
        it('follows the region and destination table of the firmware', () => {
            assert.equal(languageFor(1, 3), 'LANGS_UK_ENGLISH');
            assert.equal(languageFor(2, 2), 'LANGS_US_ENGLISH');
            assert.equal(languageFor(2, 10), 'LANGS_NA_SPANISH');
            assert.equal(languageFor(1, 11), 'LANGS_PT_PORTUGUESE');
            assert.equal(languageFor(3, 5), 'LANGS_AU_ENGLISH');
            assert.equal(languageFor(4, 8), 'LANGS_MN_CHINESE');
            assert.equal(languageFor(5, 1), 'LANGS_JA_JAPANESE');
            assert.equal(languageFor(9, 9), 'LANGS_UK_ENGLISH');
        });

        describe('in the settings', () => {
            useCleanState();

            // The region belongs to the firmware image, the destination to the car.
            function vehicleOf(region, destination) {
                return (t) =>
                    t.mock.method(vehicleState, 'current', () => ({
                        derived: { region: { value: region }, destination: { value: destination } }
                    }));
            }

            it('is the default until the user chooses one', (t) => {
                delete settings.currentSettings.languageId;
                assert.equal(settings.currentLanguageId, 'LANGS_UK_ENGLISH');
                vehicleOf(2, 2)(t);
                assert.equal(settings.currentLanguageId, 'LANGS_US_ENGLISH');
            });

            it('is the user choice once there is one', (t) => {
                settings.currentLanguageId = 'LANGS_DE_GERMAN';
                assert.equal(settings.currentSettings.languageId, 'LANGS_DE_GERMAN');
                vehicleOf(2, 2)(t);
                assert.equal(settings.currentLanguageId, 'LANGS_DE_GERMAN');
            });
        });
    });

    describe('the files', () => {
        it('are never the real ones of server/data under the test runner', () => {
            assert.ok(process.env.NODE_TEST_CONTEXT, 'this file runs under node --test');
            for (const file of [settings.USER_SETTINGS_FILE, settings.STATE_FILE]) {
                assert.notEqual(path.dirname(path.resolve(file)), DATA_DIR);
            }
            if (!process.env.MZD_USER_SETTINGS) {
                assert.ok(settings.USER_SETTINGS_FILE.startsWith(os.tmpdir()));
                assert.ok(settings.STATE_FILE.startsWith(os.tmpdir()));
            }
        });

        it('are in the temp folder too when a test file runs directly with node', () => {
            const script = `
                const settings = require(${JSON.stringify(path.join(__dirname, 'settings.js'))});
                settings.currentSettings.timeFormat = 'hrs12';
                settings.saveUserSettings();
                console.log('FILES ' + JSON.stringify([settings.USER_SETTINGS_FILE, settings.STATE_FILE]));
            `;
            const env = { ...process.env };
            for (const name of ['NODE_TEST_CONTEXT', 'MZD_USER_SETTINGS', 'MZD_EMU_STATE']) {
                delete env[name];
            }
            const before = fs.readdirSync(DATA_DIR).sort();
            const output = execFileSync(process.execPath, ['-e', script], {
                env,
                encoding: 'utf8'
            });
            const files = JSON.parse(
                output
                    .split('\n')
                    .find((line) => line.startsWith('FILES '))
                    .slice(6)
            );
            for (const file of files) {
                assert.ok(file.startsWith(os.tmpdir()), file);
            }
            assert.deepEqual(fs.readdirSync(DATA_DIR).sort(), before);
        });
    });

    describe('saving', () => {
        const dir = useTempDir();

        it('writes only what differs from the defaults to the user file', () => {
            const store = dir.open();
            store.currentSettings.timeFormat = 'hrs12';
            store.currentSettings.fmFreq = 99.5;
            store.currentLanguageId = 'LANGS_DE_GERMAN';
            store.saveUserSettings();

            assert.deepEqual(dir.read(dir.userFile), {
                languageId: 'LANGS_DE_GERMAN',
                timeFormat: 'hrs12'
            });
            // The state file holds only what differs from its defaults too.
            assert.deepEqual(dir.read(dir.stateFile), { fmFreq: 99.5 });
        });

        it('writes a file only when its content changes, and none while there is nothing to keep', () => {
            const store = dir.open();
            store.saveUserSettings();
            assert.equal(fs.existsSync(dir.userFile), false);
            assert.equal(fs.existsSync(dir.stateFile), false);

            store.currentSettings.timeFormat = 'hrs12';
            store.saveUserSettings();
            assert.equal(fs.existsSync(dir.userFile), true);
            assert.equal(fs.existsSync(dir.stateFile), false, 'no state to keep, no state file');

            const before = fs.statSync(dir.userFile).mtimeMs;
            fs.utimesSync(dir.userFile, new Date(0), new Date(0));
            store.saveUserSettings();
            assert.equal(
                fs.statSync(dir.userFile).mtimeMs,
                0,
                'an identical content is not rewritten'
            );
            assert.notEqual(before, 0);

            store.currentSettings.timeFormat = store.DEFAULT_SETTINGS.timeFormat;
            store.saveUserSettings();
            assert.deepEqual(dir.read(dir.userFile), {}, 'the key is gone once it is the default');
        });

        it('logs an error instead of throwing when a file cannot be written', (t) => {
            const logs = captureLogs(t, 'error');
            const store = dir.open();
            t.mock.method(fs, 'writeFileSync', () => {
                throw new Error('disk full');
            });
            store.currentSettings.timeFormat = 'hrs12';
            assert.doesNotThrow(() => store.saveUserSettings());
            assert.ok(logs.find({ level: 'error', scope: 'settings', message: 'disk full' }));
        });
    });

    describe('loading', () => {
        const dir = useTempDir();

        it('starts from the defaults when there are no files, and writes none', () => {
            const store = dir.open();
            assert.deepEqual(store.currentSettings, withoutLanguage(store));
            assert.equal(fs.readdirSync(dir.dir).length, 0);
        });

        it('reads the saved values back', () => {
            dir.write(dir.userFile, { timeFormat: 'hrs12', languageId: 'LANGS_FR_FRENCH' });
            dir.write(dir.stateFile, { fmFreq: 101.1, cdDisc: 'audioCd' });
            const store = dir.open();
            assert.equal(store.currentSettings.timeFormat, 'hrs12');
            assert.equal(store.currentLanguageId, 'LANGS_FR_FRENCH');
            assert.equal(store.currentSettings.fmFreq, 101.1);
            assert.equal(store.currentSettings.cdDisc, 'audioCd');
            assert.equal(store.currentSettings.distanceUnit, 'Kilometers');
        });

        for (const [name, content] of [
            ['a null root', 'null'],
            ['an array root', '[1,2]'],
            ['a string root', '"text"'],
            ['broken JSON', '{"timeFormat": ']
        ]) {
            it(`warns once and uses the defaults for ${name}; the next save overwrites it`, (t) => {
                const logs = captureLogs(t, 'warn');
                dir.write(dir.userFile, content);
                const store = dir.open();
                assert.equal(store.currentSettings.timeFormat, 'hrs24');
                assert.ok(logs.find({ level: 'warn', scope: 'settings', message: 'not usable' }));
                store.currentSettings.timeFormat = 'hrs12';
                store.saveUserSettings();
                assert.deepEqual(dir.read(dir.userFile), { timeFormat: 'hrs12' });
            });
        }

        it('ignores unknown keys and falls back to the default for a wrong value', () => {
            dir.write(dir.userFile, {
                timeFormat: 'hrs12',
                wifiMode: '1',
                hudHeight: null,
                timeZoneIndex: 12,
                madeUp: true
            });
            const store = dir.open();
            assert.equal(store.currentSettings.timeFormat, 'hrs12');
            assert.equal(store.currentSettings.timeZoneIndex, 12);
            assert.equal(store.currentSettings.wifiMode, 0);
            assert.equal(store.currentSettings.hudHeight, 0);
            assert.equal(store.currentSettings.madeUp, undefined);
        });

        it('is not changed by a __proto__ key', () => {
            dir.write(dir.userFile, '{"__proto__": {"polluted": true}, "timeFormat": "hrs12"}');
            const store = dir.open();
            assert.equal(Object.getPrototypeOf(store.currentSettings), Object.prototype);
            assert.equal(store.currentSettings.polluted, undefined);
            assert.equal({}.polluted, undefined);
            assert.equal(store.currentSettings.timeFormat, 'hrs12');
        });

        it('keeps a user key out of the state file and the other way round', () => {
            dir.write(dir.stateFile, { fmFreq: 90.1, timeFormat: 'hrs12' });
            const store = dir.open();
            assert.equal(store.currentSettings.fmFreq, 90.1);
            assert.equal(store.currentSettings.timeFormat, 'hrs24');
        });
    });

    describe('resets', () => {
        useCleanState();

        function disturb() {
            for (const row of TABLE) {
                const other = row.scope === 'user' && typeof row.default === 'string' ? '#' : null;
                if (other) {
                    settings.currentSettings[row.key] = other;
                } else if (typeof row.default === 'number') {
                    settings.currentSettings[row.key] = row.default + 1;
                }
            }
            settings.currentSettings.lastAudioSources = ['cd', 'cd', 'cd'];
            settings.currentSettings.cdDisc = 'audioCd';
            settings.currentSettings.usbSockets = { A: true, B: true };
            settings.currentSettings.amAutoMemory = [531];
        }

        it('resetGroup returns exactly the keys of its group to the defaults', () => {
            for (const name of Object.keys(GROUPS)) {
                disturb();
                const before = structuredClone(settings.currentSettings);
                const expected = TABLE.filter((row) => row.groups.includes(name)).map((r) => r.key);
                assert.deepEqual(settings.resetGroup(name), expected, name);
                for (const key of Object.keys(before)) {
                    const row = TABLE.find((entry) => entry.key === key);
                    assert.deepEqual(
                        settings.currentSettings[key],
                        expected.includes(key) ? row.default : before[key],
                        `${name}: ${key}`
                    );
                }
            }
        });

        it('has the firmware groups, one of them empty', () => {
            assert.deepEqual(
                Object.keys(GROUPS).filter((name) => !TABLE.some((r) => r.groups.includes(name))),
                ['communication']
            );
        });

        it('uses the variant value of a row when asked', () => {
            disturb();
            settings.resetGroup('sbs', { variant: 'j36ipm' });
            assert.equal(settings.currentSettings.sbsDistance, 'SCBSDistance_Middle');
            assert.equal(settings.currentSettings.scbsMode, 'SCBS_On');
            settings.resetGroup('sbs');
            assert.equal(settings.currentSettings.scbsMode, 'SCBS_Off');
        });

        it('refuses a group that does not exist', () => {
            assert.throws(() => settings.resetGroup('nothing'), /Unknown settings reset group/);
        });

        it('resetAll returns every user setting to the defaults and leaves the state alone', () => {
            disturb();
            settings.currentLanguageId = 'LANGS_DE_GERMAN';
            const state = Object.fromEntries(
                stateKeys.map((key) => [key, structuredClone(settings.currentSettings[key])])
            );
            assert.deepEqual(settings.resetAll().sort(), userKeys.slice().sort());
            for (const row of TABLE.filter(
                (entry) => entry.scope === 'user' && !entry.fromVehicle
            )) {
                assert.deepEqual(settings.currentSettings[row.key], row.default, row.key);
            }
            assert.equal(settings.currentSettings.languageId, undefined);
            assert.equal(settings.currentLanguageId, 'LANGS_UK_ENGLISH');
            for (const key of stateKeys) {
                assert.deepEqual(settings.currentSettings[key], state[key], key);
            }
        });
    });
});

function withoutLanguage(store) {
    const defaults = structuredClone(store.DEFAULT_SETTINGS);
    delete defaults.languageId;
    return defaults;
}
