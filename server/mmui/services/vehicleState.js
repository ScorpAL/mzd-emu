// The virtual car: what the vehicle profile says and what the rest of the server reads.
//
// The profile is loaded once at server start (load()) and never changes while the server runs. The
// applications read current() and build their GUI messages from it. How the car delivers each value is
// in docs/vehicle-configuration-reference.md; the profile format is in docs/vehicle-configuration.md.
//
// current() is { profile, raw, derived, flags, warnings, defaulted }:
//   profile   the profile with every start value filled in, readable names only
//   raw       the raw numbers the car would send
//   derived   what the firmware's tables give (model, destination, region, DSP file, installed masks
//             and items, head unit availability; the strings the GUI receives are in guiString)
//   flags     one entry per installed-flag message of the GUI, in the order of the firmware's tables

const logger = require('../../logger');
const { loadProfile, profileFromValue, VehicleProfileError } = require('../../vehicle');
const tables = require('../../vehicle/tables');

const SCOPE = 'vehicle';

let view = null;

// SCBS_Installed is not a flag but the raw ICA type code: 2 for the plain variant, 4 for the J36IPM one,
// 0 for neither (values 0 and 1 hide the entry). flags.json names the two codes.
function scbsValue(items) {
    const variants = tables.flags.items.find((flag) => flag.variants).variants;
    const chosen = variants.find((variant) => items[variant.item]);
    return chosen ? chosen.icaTypeValue : 0;
}

// Value and uiaId of every installed-flag message of the GUI: the items of the equipment list, then
// the flags that follow a signal (Hud_Installed, the two unit rows).
function installedFlags({ profile, derived }) {
    const items = derived.installed.items;
    const flags = tables.flags.items.map((flag) => ({
        message: flag.message,
        uiaId: flag.uiaId,
        value: flag.variants ? scbsValue(items) : Number(items[flag.item])
    }));
    for (const signal of [
        'signals.hud.installed',
        'signals.units.distanceSelectable',
        'signals.units.temperatureSelectable'
    ]) {
        const flag = tables.flags.signalFlags.find((entry) => entry.signal === signal);
        const value = signal
            .split('.')
            .reduce((node, key) => node[key], { signals: profile.signals });
        flags.push({ message: flag.message, uiaId: flag.uiaId, value: Number(value) });
    }
    return flags;
}

function install(checked) {
    view = { ...checked, flags: installedFlags(checked) };
    return view;
}

// Loads the selected profile (see vehicle/index.js loadProfile for the options) and makes it the
// current state. Throws VehicleProfileError, whose message lists every error, one per line.
function load(options = {}) {
    const loaded = loadProfile(options);
    const { profile, derived, defaulted, warnings } = loaded;
    const { destination, dsp } = derived;
    [
        `vehicle profile "${profile.name}" (selected by ${loaded.selectedBy})`,
        `region: ${derived.region.guiString} (read from jci/)`,
        `model: ${derived.model.name}`,
        `destination: ${destination.name || destination.registryName}`,
        `audio tuning file: ${dsp.file}${dsp.linkChanged ? '' : ' (link unchanged)'}`,
        ...(defaulted.length > 0 ? [`start values used for: ${defaulted.join(', ')}`] : [])
    ].forEach((line) => logger.info(SCOPE, '%s', line));
    warnings.forEach((warning) => logger.warn(SCOPE, '%s', warning));
    return install(loaded);
}

// Makes an already parsed profile the current state (tests).
//   options.jciDir  firmware tree (default jci/)
//   options.label   name used in messages
function loadValue(value, options = {}) {
    return install(profileFromValue(value, { label: 'profile', ...options }));
}

// The current state. Throws if load() was not called.
function current() {
    if (!view) {
        throw new Error(
            'The vehicle state is not loaded: call vehicleState.load() at server start.'
        );
    }
    return view;
}

module.exports = { load, loadValue, current, VehicleProfileError };
