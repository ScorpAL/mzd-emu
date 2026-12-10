// The vehicle profile: what the virtual car is. Public API of this folder.
//
//   loadProfile(options) -> { profile, raw, derived, warnings, defaulted, selectedBy }
//
// The MMUI reads it through server/mmui/services/vehicleState.js. The profile format is documented in
// docs/vehicle-configuration.md; the firmware tables behind it are in data/.

const fs = require('fs');
const path = require('path');
const { validateProfile } = require('./validate');
const { readRegion } = require('./region');
const { selectProfileName } = require('./selection');

const REPO_ROOT = path.join(__dirname, '..', '..');
const PROFILES_DIR = path.join(REPO_ROOT, 'server', 'config', 'profiles');
const JCI_DIR = path.join(REPO_ROOT, 'jci');

// Thrown when the profile or the region cannot be used. `errors` has one message per problem;
// `message` joins them, one per line.
class VehicleProfileError extends Error {
    constructor(errors) {
        super(errors.join('\n'));
        this.name = 'VehicleProfileError';
        this.errors = errors;
    }
}

// JSON.parse messages of the "Unexpected token" kind quote the start of the text; never repeat it. The
// other messages give the position ("at position 5 (line 1 column 6)") and quote nothing, so they stay.
// A UTF-8 byte order mark (Windows PowerShell writes one) is skipped.
function parseProfileFile(text, label) {
    try {
        return JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch (error) {
        const reason = error.message.replace(/^Unexpected token.*$/s, 'unexpected character');
        throw new VehicleProfileError([`${label}: invalid JSON: ${reason}.`]);
    }
}

// Loads and checks the selected profile.
//   options.name         profile name; default: selectProfileName({ env, runtime })
//   options.env          environment (default process.env)
//   options.runtime      parsed runtime.json (default: server/config/runtime.json)
//   options.profilesDir  folder of the profiles (default: MZD_VEHICLE_PROFILES_DIR, else server/config/profiles)
//   options.jciDir       firmware tree (default: MZD_JCI_DIR, else jci/)
// The two variables are emulator-only and exist for the process tests (the forked server reads a test
// profile and a one-file firmware tree); the car has nothing like them.
// Returns { profile, raw, derived, warnings, defaulted, selectedBy }:
//   profile    the profile with every start value filled in, readable names only
//   raw        the raw numbers the car would send
//   derived    values computed with the firmware's tables (model, destination, DSP file,
//              installed-flag masks, head unit availability, region)
//   warnings   messages that do not stop the start
//   defaulted  paths of the fields that took their start value
// Throws VehicleProfileError (all errors at once); nothing is fixed silently.
function loadProfile(options = {}) {
    const env = options.env || process.env;
    const profilesDir = options.profilesDir || env.MZD_VEHICLE_PROFILES_DIR || PROFILES_DIR;
    const jciDir = options.jciDir || env.MZD_JCI_DIR || JCI_DIR;
    let selected;
    try {
        if (options.name !== undefined) {
            selected = selectProfileName({ env: {}, runtime: { vehicleProfile: options.name } });
            selected.source = 'options.name';
        } else {
            const runtime = options.runtime || require('../config/runtime.json');
            selected = selectProfileName({ env, runtime });
        }
    } catch (error) {
        // selection.js names runtime.json for an option; the real source is options.name.
        const message =
            options.name !== undefined
                ? error.message.replace('(from runtime.json)', '(from options.name)')
                : error.message;
        throw new VehicleProfileError([message]);
    }
    const fileName = `${selected.name}.json`;
    const label = `profiles/${fileName}`;

    let text;
    try {
        text = fs.readFileSync(path.join(profilesDir, fileName), 'utf8');
    } catch (error) {
        throw new VehicleProfileError([
            error.code === 'ENOENT'
                ? `${label}: profile not found (selected by ${selected.source}).`
                : `${label}: cannot read profile: ${error.code || 'unknown error'}.`
        ]);
    }
    const source = parseProfileFile(text, label);

    const checked = profileFromValue(source, { label, fileName: selected.name, jciDir });
    return { ...checked, selectedBy: selected.source };
}

// Checks a profile that is already parsed (the loader's second half; tests use it directly).
// Returns { profile, raw, derived, warnings, defaulted } or throws VehicleProfileError.
//   options.label     name used in messages (default "profile")
//   options.fileName  the name the profile would have as a file (default: its own name)
//   options.jciDir    firmware tree (default jci/)
function profileFromValue(value, options = {}) {
    const jciDir = options.jciDir || JCI_DIR;
    const errors = [];
    let region = null;
    try {
        region = readRegion(jciDir);
    } catch (e) {
        errors.push(e.message);
    }
    const result = validateProfile(value, {
        label: options.label || 'profile',
        fileName: options.fileName,
        dspFileExists: (name) => fs.existsSync(path.join(jciDir, 'dsp', name))
    });
    errors.push(...result.errors);
    if (errors.length > 0) {
        throw new VehicleProfileError(errors);
    }
    return {
        profile: result.profile,
        raw: result.raw,
        derived: { ...result.derived, region },
        warnings: result.warnings,
        defaulted: result.defaulted
    };
}

module.exports = {
    loadProfile,
    profileFromValue,
    VehicleProfileError,
    PROFILES_DIR,
    JCI_DIR
};
