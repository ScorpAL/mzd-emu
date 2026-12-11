const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { loadProfile, VehicleProfileError, PROFILES_DIR } = require('./index');
const tables = require('./tables');

const ROOT_XML = '<Registry><Node key="Region" data="S16" value="1"/></Registry>';

// A profile of a car without a HUD: illustrative, a J72A for Canada.
const NO_HUD = {
    name: 'j72a-canada-no-hud',
    car: { model: 'J72A', destination: 'CA', micType: 1 },
    equipment: [
        'AutoDoorLockAT',
        'AutoDoorRelock',
        'AutoWiper',
        'BSM',
        'BuzzerAnswerback',
        'HBC',
        'HeadlightON',
        'LDW',
        'LightTimeoutDoorClosed',
        'LightTimeoutDoorOpen',
        'ParkingSensor',
        'SBS',
        'ThreeFlash'
    ],
    signals: {
        hud: { installed: false },
        tsr: { status: 'TSR_Disabled', mode: 'TSR_Default' },
        bose: false
    },
    headUnit: { carPlayAndroidAuto: true }
};

describe('vehicle profile loader', () => {
    let dir;
    let profilesDir;
    let jciDir;

    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mzd-profile-'));
        profilesDir = path.join(dir, 'profiles');
        jciDir = path.join(dir, 'jci');
        fs.mkdirSync(profilesDir);
        fs.mkdirSync(path.join(jciDir, 'settings', 'configurations'), { recursive: true });
        fs.writeFileSync(
            path.join(jciDir, 'settings', 'configurations', 'maz_cmu-root.xml'),
            ROOT_XML
        );
        // Every audio tuning file the firmware table can choose exists in the test tree.
        fs.mkdirSync(path.join(jciDir, 'dsp'));
        for (const { file } of tables.dsp.files) {
            fs.writeFileSync(path.join(jciDir, 'dsp', file), '');
        }
    });

    afterEach(() => {
        fs.rmSync(dir, { recursive: true, force: true });
    });

    function write(name, content) {
        fs.writeFileSync(
            path.join(profilesDir, `${name}.json`),
            typeof content === 'string' ? content : JSON.stringify(content)
        );
    }

    function load(options) {
        return loadProfile({ profilesDir, jciDir, env: {}, runtime: {}, ...options });
    }

    // The shipped profile is checked against the temporary firmware tree above (region 1, every
    // audio tuning file present), so these tests need neither the real jci/ nor depend on it.
    describe('the shipped profile', () => {
        function loadShipped() {
            return loadProfile({ profilesDir: PROFILES_DIR, jciDir, env: {}, runtime: {} });
        }

        it('is default.json and the profile selected when nothing is set', () => {
            assert.ok(fs.existsSync(path.join(PROFILES_DIR, 'default.json')));
            const result = loadShipped();
            assert.equal(result.selectedBy, 'default');
            assert.equal(result.profile.name, 'default');
        });

        it('loads without warnings', () => {
            const result = loadShipped();
            assert.deepEqual(result.warnings, []);
            assert.equal(result.derived.region.guiString, 'Region_Europe');
        });

        it('computes what the user guide says for the shipped profile', () => {
            const { derived, raw, profile, defaulted } = loadShipped();
            assert.equal(derived.model.name, 'J72A');
            assert.equal(derived.model.row, 25);
            assert.equal(derived.model.value, 15);
            assert.equal(raw.vehicleType, 114);
            assert.equal(derived.destination.guiString, 'SETTINGS_Destination_EU');
            assert.equal(derived.dsp.file, 'dsp_hoshiden_J72-Bose.xml');
            assert.equal(derived.dsp.row, 42);
            assert.equal(profile.equipment.length, 24);
            assert.ok(profile.equipment.includes('LDWSSound'));
            assert.equal(profile.headUnit.navigationCard, true);
            assert.equal(profile.signals.phone.bluetoothConnected, true);
            assert.ok(defaulted.includes('signals.ignition'));
        });

        it('is free of personal data', () => {
            const text = fs.readFileSync(path.join(PROFILES_DIR, 'default.json'), 'utf8');
            assert.doesNotMatch(text, /[A-HJ-NPR-Z0-9]{17}/, 'no VIN-like string');
        });
    });

    it('computes what the user guide says for the profile without a HUD', () => {
        write('j72a-canada-no-hud', NO_HUD);
        const { derived, warnings, profile } = load({ name: 'j72a-canada-no-hud' });
        assert.deepEqual(warnings, []);
        assert.equal(derived.model.name, 'J72A');
        assert.equal(derived.destination.name, 'CA');
        assert.equal(derived.destination.row, 2);
        assert.equal(derived.destination.guiString, 'SETTINGS_Destination_CA');
        assert.equal(derived.dsp.row, 43);
        assert.equal(profile.signals.hud.type, null);
    });

    it('selects the profile by option, environment, runtime.json, then default', () => {
        write('default', {});
        write('from-env', { description: 'env' });
        write('from-runtime', { description: 'runtime' });
        assert.equal(load({}).profile.name, 'default');
        assert.equal(
            load({ runtime: { vehicleProfile: 'from-runtime' } }).profile.description,
            'runtime'
        );
        assert.equal(
            load({
                env: { MZD_VEHICLE_PROFILE: 'from-env' },
                runtime: { vehicleProfile: 'from-runtime' }
            }).profile.description,
            'env'
        );
        const named = load({ name: 'from-runtime', env: { MZD_VEHICLE_PROFILE: 'from-env' } });
        assert.equal(named.profile.description, 'runtime');
        assert.equal(named.selectedBy, 'options.name');
    });

    it('refuses a profile name that is not a plain file name', () => {
        for (const name of ['', '../x', 'a/b', '.hidden']) {
            assert.throws(() => load({ name }), /not a plain profile name/, name);
        }
    });

    it('uses the file name as the profile name when the profile has none', () => {
        write('my-car', {});
        assert.equal(load({ name: 'my-car' }).profile.name, 'my-car');
        write('named', { name: 'Shown' });
        assert.equal(load({ name: 'named' }).profile.name, 'Shown');
    });

    it('reports a missing profile and invalid JSON by file name', () => {
        assert.throws(() => load({ name: 'nope' }), {
            name: 'VehicleProfileError',
            message: 'profiles/nope.json: profile not found (selected by options.name).'
        });
        write('broken', '{ "car": ');
        assert.throws(
            () => load({ name: 'broken' }),
            /^VehicleProfileError: profiles\/broken\.json: invalid JSON: /
        );
    });

    it('tells a profile that cannot be read from one that is missing', () => {
        fs.mkdirSync(path.join(profilesDir, 'folder.json'));
        assert.throws(() => load({ name: 'folder' }), {
            name: 'VehicleProfileError',
            message: 'profiles/folder.json: cannot read profile: EISDIR.'
        });
    });

    it('skips a UTF-8 byte order mark', () => {
        write('bom', '\uFEFF{"description":"with mark"}');
        assert.equal(load({ name: 'bom' }).profile.description, 'with mark');
    });

    it('names the real source of an invalid option name', () => {
        assert.throws(() => load({ name: '../x' }), {
            name: 'VehicleProfileError',
            message: /\(from options\.name\)/
        });
        assert.throws(
            () => load({ runtime: { vehicleProfile: '../x' } }),
            /\(from runtime\.json\)/
        );
    });

    it('does not repeat the content of a file that is not JSON', () => {
        write('secret', 'password=hunter2');
        assert.throws(
            () => load({ name: 'secret' }),
            (error) => /invalid JSON/.test(error.message) && !/hunter2|password/.test(error.message)
        );
    });

    it('stops with every error, region included, in one error object', () => {
        write('bad', { car: { model: 'CX-5' } });
        fs.rmSync(path.join(jciDir, 'settings'), { recursive: true });
        let error;
        try {
            load({ name: 'bad' });
        } catch (e) {
            error = e;
        }
        assert.ok(error instanceof VehicleProfileError);
        assert.equal(error.errors.length, 2);
        assert.match(
            error.errors[0],
            /^jci\/settings\/configurations\/maz_cmu-root\.xml: cannot read/
        );
        assert.match(error.errors[1], /^profiles\/bad\.json: car\.model "CX-5" is not allowed/);
        assert.equal(error.message, error.errors.join('\n'));
    });

    it('does not start when the region is missing, even for a valid profile', () => {
        write('ok', {});
        fs.writeFileSync(
            path.join(jciDir, 'settings', 'configurations', 'maz_cmu-root.xml'),
            '<Registry/>'
        );
        assert.throws(() => load({ name: 'ok' }), /cannot read the Region node/);
    });

    it('takes the region from the jci tree it is given', () => {
        write('ok', {});
        fs.writeFileSync(
            path.join(jciDir, 'settings', 'configurations', 'maz_cmu-root.xml'),
            ROOT_XML.replace('value="1"', 'value="5"')
        );
        const result = load({ name: 'ok' });
        assert.equal(result.derived.region.guiString, 'Region_Japan');
        assert.equal(result.derived.region.value, 5);
    });

    it('falls back to dsp_J36A-Bose.xml when jci/dsp lacks the chosen file', () => {
        write('j78', { car: { model: 'J78A', micType: 1 }, signals: { bose: true } });
        fs.rmSync(path.join(jciDir, 'dsp', 'dsp_hoshiden_J78-Bose.xml'));
        const missing = load({ name: 'j78' });
        assert.equal(missing.derived.dsp.file, 'dsp_J36A-Bose.xml');
        assert.deepEqual(missing.warnings, [
            'profiles/j78.json: warning: the audio tuning file dsp_hoshiden_J78-Bose.xml is missing; the firmware uses dsp_J36A-Bose.xml instead.'
        ]);
        fs.writeFileSync(path.join(jciDir, 'dsp', 'dsp_hoshiden_J78-Bose.xml'), '');
        const present = load({ name: 'j78' });
        assert.equal(present.derived.dsp.file, 'dsp_hoshiden_J78-Bose.xml');
        assert.deepEqual(present.warnings, []);
    });
});
