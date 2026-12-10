// The firmware's own tables and the pure functions that apply them.
//
// Everything here is a function of the JSON files in data/, which are generated from the verified
// extraction of svcjciblmsettings.so and the UIA libraries (see data/README.md). Nothing in this
// file chooses a value: a missing row is reported as "no row", never replaced.

const model = require('./data/model.json');
const destination = require('./data/destination.json');
const dsp = require('./data/dsp.json');
const flags = require('./data/flags.json');
const hardware = require('./data/hardware.json');
const signals = require('./data/signals.json');
const regionData = require('./data/region.json');
const rawInputs = require('./data/raw-inputs.json');
const startValues = require('./data/start-values.json');

const WILDCARD = model.wildcard;

function matches(rowValue, value) {
    return rowValue === WILDCARD || rowValue === value;
}

function modelByValue(value) {
    return model.enum.find((entry) => entry.value === value);
}

function modelByName(name) {
    return model.enum.find((entry) => entry.name === name);
}

// BLM_SETTINGS_ConvertVehicleModelTypeFromVBSToSettings. The GUI string of Undefined (0) is the one
// of J36: libjciuiasyssettings.so maps 0 to 1 (A1 noMatchResult.uiaShows).
function convertModel({ vehicleType, brand, vehiclePic, cmuType }) {
    const row = model.rows.find(
        (candidate) =>
            candidate.vehicleType === vehicleType &&
            matches(candidate.brand, brand) &&
            matches(candidate.vehiclePic, vehiclePic) &&
            matches(candidate.cmuType, cmuType)
    );
    let cmuConfig = row ? row.cmuConfig : model.cmuConfigRule.noMatchInitial;
    const forced = model.cmuConfigRule.forcedToOneWhen;
    if (cmuType > forced.cmuTypeAbove || cmuType === forced.cmuTypeEquals) {
        cmuConfig = 1;
    }
    const entry = row ? modelByValue(row.modelValue) : modelByValue(model.noMatch.modelValue);
    const guiEntry = row ? entry : modelByName(model.noMatch.guiModel);
    return {
        value: entry.value,
        name: entry.name,
        guiString: guiEntry.guiString,
        row: row ? row.row : null,
        cmuConfig
    };
}

// BLM_SETTINGS_PrioritizeAndSetDestination. A code that matches no row is left as written.
function prioritizeDestination({ destinationCode, canada, mexico, brazil }) {
    const row = destination.rows.find(
        (candidate) =>
            candidate.destinationCode === destinationCode &&
            matches(candidate.canada, canada) &&
            matches(candidate.mexico, mexico) &&
            matches(candidate.brazil, brazil)
    );
    const value = row ? row.result : destinationCode;
    const entry = destination.enum.find((candidate) => candidate.value === value);
    return {
        value,
        registryName: entry ? entry.registryName : null,
        name: entry ? entry.profileName : null,
        guiString: entry ? entry.guiString : destination.unknownGuiString,
        uiaEnum: (
            entry || destination.enum.find((e) => e.guiString === destination.unknownGuiString)
        ).uiaEnum,
        row: row ? row.row : null
    };
}

// For each readable name, the raw numbers of the first table row that produces it (a wildcard column
// takes the registry default of raw-inputs.json). `null` for a name no row produces.
function expansions(rows, entries, resultOf, nameOf, keys) {
    const defaults = Object.fromEntries(
        rawInputs.inputs.map((input) => [input.key, input.default])
    );
    const result = {};
    for (const entry of entries.filter(nameOf)) {
        const row = rows.find((candidate) => resultOf(candidate) === entry.value);
        result[nameOf(entry)] = row
            ? {
                  row: row.row,
                  ...Object.fromEntries(
                      keys.map((key) => [key, row[key] === WILDCARD ? defaults[key] : row[key]])
                  )
              }
            : null;
    }
    return result;
}

const modelExpansions = expansions(
    model.rows,
    model.enum,
    (row) => row.modelValue,
    (entry) => entry.name,
    ['vehicleType', 'brand', 'vehiclePic', 'cmuType']
);
const destinationExpansions = expansions(
    destination.rows,
    destination.enum,
    (row) => row.result,
    (entry) => entry.profileName,
    ['destinationCode', 'canada', 'mexico', 'brazil']
);

function dspFileName(index) {
    return dsp.files.find((entry) => entry.index === index).file;
}

// UpdateSymLinkForDSPConfiguration. `fileExists(name)` is the firmware's stat() of the chosen
// file; without it every file counts as present. With no matching row the link is unchanged.
function selectDsp(
    { bose, modelValue, dspMic, micType, roofType, vehiclePic },
    fileExists = () => true
) {
    const row = dsp.rows.find(
        (candidate) =>
            candidate.modelValue === modelValue &&
            matches(candidate.bose, bose) &&
            matches(candidate.dspMic, dspMic) &&
            matches(candidate.micType, micType) &&
            matches(candidate.roofType, roofType)
    );
    if (!row) {
        return {
            matched: false,
            row: null,
            file: dsp.noMatch.link,
            linkChanged: false,
            vehiclePicOverride: false,
            missingFile: null
        };
    }
    let index = row.fileIndex;
    const override = dsp.vehiclePicOverride;
    let overridden = false;
    if (vehiclePic === override.whenVehiclePic) {
        const rule = override.replace.find((entry) => entry.fromIndex === index);
        if (rule) {
            index = rule.toIndex;
            overridden = true;
        }
    }
    let file = dspFileName(index);
    let missingFile = null;
    if (!fileExists(file)) {
        missingFile = file;
        file = dspFileName(dsp.missingFileFallbackIndex);
    }
    return {
        matched: true,
        row: row.row,
        file,
        linkChanged: true,
        vehiclePicOverride: overridden,
        missingFile
    };
}

// Profile equipment items with their mask bit. SCBS is decided by one ICA type code that the
// firmware caches as VehicleStatus2 bit 0x40 or 0x80 (the profile names the two variants).
const EQUIPMENT = new Map();
for (const flag of flags.items) {
    if (flag.variants) {
        for (const variant of flag.variants) {
            EQUIPMENT.set(variant.item, {
                item: variant.item,
                message: flag.message,
                mask: flag.mask,
                bit: Number(variant.bit),
                typeCodes: null
            });
        }
    } else {
        EQUIPMENT.set(flag.item, {
            item: flag.item,
            message: flag.message,
            mask: flag.mask,
            bit: flag.mask ? Number(flag.bit) : 0,
            typeCodes: flag.typeCodes || null
        });
    }
}

const UNIT_BITS = {};
for (const flag of flags.signalFlags) {
    if (flag.signal && flag.signal.startsWith('signals.units.')) {
        UNIT_BITS[flag.signal] = { mask: flag.mask, bit: Number(flag.bit) };
    }
}

// The two registry masks for a list of items and the unit flags, starting from the firmware's
// default values (which contain the two unit bits).
function installedMasks(items, units) {
    const masks = {
        VehicleStatus: flags.masks.VehicleStatus.default,
        VehicleStatus2: flags.masks.VehicleStatus2.default
    };
    for (const item of items) {
        const entry = EQUIPMENT.get(item);
        if (entry.mask) {
            masks[entry.mask] |= entry.bit;
        }
    }
    for (const [path, unit] of Object.entries(UNIT_BITS)) {
        const selectable = units[path.slice('signals.units.'.length)];
        masks[unit.mask] = selectable ? masks[unit.mask] | unit.bit : masks[unit.mask] & ~unit.bit;
    }
    return {
        VehicleStatus: masks.VehicleStatus >>> 0,
        VehicleStatus2: masks.VehicleStatus2 >>> 0
    };
}

function inRanges(ranges, code) {
    return ranges.some(([low, high]) => code >= low && code <= high);
}

// Which items one family of shared configuration codes can produce, for every code (pair).
// Returns the possible sets as sorted arrays, smallest first.
function possibleSets(family) {
    const members = family.items.map((item) => EQUIPMENT.get(item));
    const [low, high] = family.codeRange;
    const found = new Map();
    const pairs = family.inputs.length === 2;
    for (let first = low; first <= high; first++) {
        for (let second = pairs ? low : 0; second <= (pairs ? high : 0); second++) {
            const set = members
                .filter((member) => {
                    const codes = member.typeCodes;
                    if (family.inputs[0] === 'pcsMrcc') {
                        return inRanges(codes.pcsMrcc, first);
                    }
                    return (
                        inRanges(codes.fsc, first) && (!codes.lka || inRanges(codes.lka, second))
                    );
                })
                .map((member) => member.item)
                .sort();
            found.set(set.join(','), set);
        }
    }
    return [...found.values()].sort(
        (a, b) => a.length - b.length || a.join(',').localeCompare(b.join(','))
    );
}

const FAMILIES = flags.combinationFamilies.map((family) => ({
    ...family,
    sets: possibleSets(family)
}));

module.exports = {
    model,
    destination,
    dsp,
    flags,
    hardware,
    signals,
    regionData,
    rawInputs,
    startValues,
    modelExpansions,
    destinationExpansions,
    EQUIPMENT,
    FAMILIES,
    convertModel,
    prioritizeDestination,
    selectDsp,
    installedMasks
};
