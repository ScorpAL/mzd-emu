// Validation and expansion of a vehicle profile (docs/vehicle-configuration.md is the spec).
//
// validateProfile() is a pure function of the parsed profile: it returns every error and warning
// (nothing is fixed silently), the normalised profile with the start values filled in, the raw
// numbers and the values the firmware's tables derive from them. One function per section of the
// profile; the plain yes/no and choice fields are driven by the FIELDS table.

const tables = require('./tables');

const TOP_KEYS = ['name', 'description', 'car', 'equipment', 'signals', 'headUnit'];
// The audio tuning inputs are car fields; the other raw numbers stay in car.raw.
const DSP_FIELDS = ['dspMic', 'micType', 'roofType'];
const MODEL_INPUTS = ['vehicleType', 'brand', 'vehiclePic', 'cmuType'];
const DESTINATION_INPUTS = ['destinationCode', 'canada', 'mexico', 'brazil'];
const RAW_INPUTS = new Map(tables.rawInputs.inputs.map((input) => [input.key, input]));
const RAW_KEYS = [...RAW_INPUTS.keys()];

const STEERING = tables.signals.steeringWheel.values;
const HUD_TYPES = tables.signals.hudType.values;
const TSR_STATUS = tables.signals.tsrStatus.values;
const TSR_MODES = tables.signals.tsrMode.values;
const CD_DVD_STATUS = tables.signals.cdDvdConfigStatus.values;
const HUB_SCHEMES = tables.hardware.hubSchemes;
const SCHEME_WITH_PROJECTION = tables.hardware.wirelessCarPlayNeedsScheme;

// The fields that hold one value: a yes/no field (no `allowed`) or a choice. A field left out takes
// its start value (start-values.json); the order is the order of the profile file.
const FIELDS = [
    { path: 'car.steeringWheel', allowed: STEERING.map((s) => s.name) },
    { path: 'signals.hud.installed' },
    { path: 'signals.hud.type', allowed: [null, ...HUD_TYPES.map((t) => t.name)] },
    { path: 'signals.tsr.status', allowed: TSR_STATUS.map((t) => t.name) },
    { path: 'signals.tsr.mode', allowed: TSR_MODES.map((t) => t.name) },
    { path: 'signals.cdDvdUnit.dvdConfigStatus', allowed: CD_DVD_STATUS.map((t) => t.name) },
    { path: 'signals.newBsm' },
    { path: 'signals.bose' },
    { path: 'signals.units.distanceSelectable' },
    { path: 'signals.units.temperatureSelectable' },
    { path: 'signals.ignition' },
    { path: 'signals.phone.bluetoothConnected' },
    { path: 'signals.phone.carPlayConnected' },
    { path: 'signals.phone.carPlaySettings' },
    { path: 'signals.phone.androidAutoConnected' },
    { path: 'signals.phone.androidAutoSettings' },
    { path: 'headUnit.wirelessCarPlay' },
    { path: 'headUnit.navigationCard' }
];

// The allowed keys of a section, as a tree: a key with a tree is a section, a key with null a field.
function shapeOf(prefix) {
    const shape = {};
    for (const { path } of FIELDS) {
        if (path.startsWith(`${prefix}.`)) {
            const [key, ...rest] = path.slice(prefix.length + 1).split('.');
            shape[key] = rest.length > 0 ? shapeOf(`${prefix}.${key}`) : null;
        }
    }
    return shape;
}
const SHAPES = {
    car: {
        model: null,
        destination: null,
        steeringWheel: null,
        ...Object.fromEntries(DSP_FIELDS.map((key) => [key, null])),
        raw: Object.fromEntries(
            RAW_KEYS.filter((key) => !DSP_FIELDS.includes(key)).map((key) => [key, null])
        )
    },
    signals: shapeOf('signals'),
    headUnit: {
        carPlayAndroidAuto: null,
        usbHubScheme: null,
        wirelessCarPlay: null,
        navigationCard: null
    }
};

// A short example of each section, shown when it is not an object.
const EXAMPLES = {
    car: '{ "model": "J72A", "destination": "EU" }',
    'car.raw': '{ "destinationCode": 3 }',
    signals: '{ "hud": { "installed": true, "type": "WHUD_color" }, "bose": true }',
    'signals.hud': '{ "installed": true, "type": "WHUD_color" }',
    'signals.tsr': '{ "status": "TSR_Enabled", "mode": "TSR_New" }',
    'signals.cdDvdUnit': '{ "dvdConfigStatus": "DVD_NOT_EQUIPPED" }',
    'signals.units': '{ "distanceSelectable": true, "temperatureSelectable": true }',
    'signals.phone': '{ "bluetoothConnected": true }',
    headUnit: '{ "carPlayAndroidAuto": true, "navigationCard": true }'
};

// Where the profile writes a raw input.
const rawPath = (key) => (DSP_FIELDS.includes(key) ? `car.${key}` : `car.raw.${key}`);

// Document order of the fields, for the list of fields that took a start value.
const FIELD_ORDER = [
    'car.model',
    'car.destination',
    'car.steeringWheel',
    ...RAW_KEYS.map(rawPath),
    ...tables.startValues.fields.map((field) => field.path)
];

const START = new Map(tables.startValues.fields.map((field) => [field.path, field.value]));
const start = (path) => START.get(path);

const MODEL_NAMES = tables.model.enum
    .filter((e) => e.reachable || e.value === 0)
    .map((e) => e.name);
const REACHABLE_MODELS = tables.model.enum.filter((e) => e.reachable).map((e) => e.name);
const DESTINATION_NAMES = tables.destination.enum
    .filter((e) => e.profileName)
    .map((e) => e.profileName);
const REGISTRY_ONLY_DESTINATIONS = tables.destination.enum
    .filter((e) => !e.profileName)
    .map((e) => e.registryName)
    .concat(['ChinaTaiwan']);
const DESTINATION_MEANING = {
    JP: 'Japan',
    NA: 'North America',
    EU: 'Europe',
    CT: 'China and Taiwan',
    '4A': 'the market group the firmware calls 4A',
    MX: 'Mexico',
    CA: 'Canada'
};
const ITEM_NAMES = [...tables.EQUIPMENT.keys()];

// The value as JSON text. JSON.stringify turns NaN and the infinities into null; the message must say
// what the value is.
function json(value) {
    if (typeof value === 'number' && !Number.isFinite(value)) {
        return String(value);
    }
    return JSON.stringify(value);
}

function isObject(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const setText = (set) => `{${set.join(', ')}}`;

// Reads `path` below `object` ("signals.hud.type"); undefined when any step is missing.
function read(object, path) {
    return path.split('.').reduce((node, key) => (isObject(node) ? node[key] : undefined), object);
}

// ---- what every check shares: the messages and the start values taken ----

function makeContext(profile, label) {
    const ctx = { profile, errors: [], warnings: [], defaulted: [] };
    ctx.error = (text) => ctx.errors.push(`${label}: ${text}`);
    ctx.warn = (text) => ctx.warnings.push(`${label}: warning: ${text}`);
    // A field read: its value, or its start value (recorded) when left out.
    ctx.field = (path) => {
        const value = read(profile, path);
        if (value === undefined) {
            ctx.defaulted.push(path);
            return { value: start(path), given: false };
        }
        return { value, given: true };
    };
    return ctx;
}

function checkKeys(ctx, object, allowed, where) {
    for (const key of Object.keys(object)) {
        if (allowed.includes(key)) {
            continue;
        }
        if (where === 'at the top level' && key === 'firmware') {
            ctx.error(
                `unknown key "firmware" at the top level. The region is read from jci/settings/configurations/maz_cmu-root.xml, not from the profile.`
            );
        } else {
            ctx.error(`unknown key ${json(key)} ${where}. Allowed: ${allowed.join(', ')}.`);
        }
    }
}

// Checks that a section is an object that has only the keys of `shape`, and the same for its
// sections.
function checkShape(ctx, value, where, shape) {
    if (value === undefined) {
        return;
    }
    if (!isObject(value)) {
        ctx.error(
            `${where} must be an object, got ${json(value)}.` +
                (EXAMPLES[where] ? ` Example: ${EXAMPLES[where]}.` : '')
        );
        return;
    }
    checkKeys(ctx, value, Object.keys(shape), `in ${where}`);
    for (const [key, child] of Object.entries(shape)) {
        if (child) {
            checkShape(ctx, value[key], `${where}.${key}`, child);
        }
    }
}

// The value of one FIELDS entry; a wrong value is an error and gives the start value.
function checkField(ctx, { path, allowed }) {
    const { value, given } = ctx.field(path);
    if (!given) {
        return value;
    }
    if (!allowed && typeof value === 'boolean') {
        return value;
    }
    if (allowed && allowed.includes(value)) {
        return value;
    }
    ctx.error(
        allowed
            ? `${path} ${json(value)} is not allowed. Allowed: ${allowed.map(String).join(', ')}.`
            : `${path} must be true or false, got ${json(value)}.`
    );
    return start(path);
}

function checkFields(ctx, prefix) {
    const values = {};
    for (const spec of FIELDS.filter((field) => field.path.startsWith(`${prefix}.`))) {
        values[spec.path] = checkField(ctx, spec);
    }
    return values;
}

// ---- top level ----

function checkTopLevel(ctx, fileName) {
    const { profile } = ctx;
    checkKeys(ctx, profile, TOP_KEYS, 'at the top level');
    for (const key of ['name', 'description']) {
        if (profile[key] !== undefined && typeof profile[key] !== 'string') {
            ctx.error(`${key} must be a string, got ${json(profile[key])}.`);
        }
    }
    return {
        name: typeof profile.name === 'string' ? profile.name : fileName,
        description: typeof profile.description === 'string' ? profile.description : ''
    };
}

// ---- car ----

// The readable model name, or undefined when it is left out or wrong (an error).
function checkModelName(ctx, name) {
    if (name === undefined || (typeof name === 'string' && MODEL_NAMES.includes(name))) {
        return name;
    }
    const unreachable = tables.model.enum.find(
        (e) => e.name === name && !e.reachable && e.value !== 0
    );
    if (unreachable) {
        ctx.error(
            `car.model ${json(name)} can never occur: no row of the model table produces it in firmware 74.00.324. Reachable: ${REACHABLE_MODELS.join(', ')}.`
        );
    } else if (typeof name !== 'string') {
        ctx.error(`car.model must be a string, got ${json(name)}.`);
    } else {
        ctx.error(
            `car.model ${json(name)} is not allowed. Allowed: ${MODEL_NAMES.join(', ')}. car.model is the car's project code, not a car name or a head unit model; see "Model codes" in docs/vehicle-configuration.md.`
        );
    }
    return null;
}

function checkDestinationName(ctx, name) {
    if (name === undefined || DESTINATION_NAMES.includes(name)) {
        return name;
    }
    if (typeof name !== 'string') {
        ctx.error(`car.destination must be a string, got ${json(name)}.`);
        return null;
    }
    const tail = REGISTRY_ONLY_DESTINATIONS.includes(name)
        ? ` The GUI never receives ${json(name)}; a raw code can be set in car.raw.destinationCode.`
        : '';
    const allowed = DESTINATION_NAMES.map((n) => `${n} (${DESTINATION_MEANING[n]})`).join(', ');
    ctx.error(`car.destination ${json(name)} is not allowed. Allowed: ${allowed}.${tail}`);
    return null;
}

// The raw numbers the profile gives (car.raw and the audio tuning fields), type and range checked.
function checkRawNumbers(ctx, car) {
    const given = { ...(isObject(car.raw) ? car.raw : {}) };
    for (const key of DSP_FIELDS) {
        if (car[key] !== undefined) {
            given[key] = car[key];
        }
    }
    const chosen = {};
    for (const key of RAW_KEYS) {
        const value = given[key];
        const input = RAW_INPUTS.get(key);
        if (value === undefined) {
            continue;
        }
        if (!Number.isInteger(value)) {
            ctx.error(`${rawPath(key)} must be an integer, got ${json(value)}.`);
        } else if (value < input.min || value > input.max) {
            ctx.error(`${rawPath(key)} ${value} is out of range ${input.min}..${input.max}.`);
        } else {
            chosen[key] = value;
        }
    }
    return { given, chosen };
}

// The effective raw numbers: a given key, else the expansion of the readable name, else the
// registry default (recorded as a start value).
function resolveRaw(ctx, { given, chosen }, modelName, destinationName) {
    const expand = (table, name) => (name === undefined || name === null ? null : table[name]);
    const modelExpansion = expand(tables.modelExpansions, modelName);
    const destinationExpansion = expand(tables.destinationExpansions, destinationName);
    const raw = {};
    for (const key of RAW_KEYS) {
        const expansion = MODEL_INPUTS.includes(key) ? modelExpansion : destinationExpansion;
        if (chosen[key] !== undefined) {
            raw[key] = chosen[key];
        } else if (expansion && expansion[key] !== undefined) {
            raw[key] = expansion[key];
        } else {
            raw[key] = RAW_INPUTS.get(key).default;
            if (given[key] === undefined) {
                ctx.defaulted.push(rawPath(key));
            }
        }
    }
    return raw;
}

// The model table's answer for the raw numbers, checked against car.model.
function deriveModel(ctx, raw, chosen, modelName) {
    const model = tables.convertModel(raw);
    const inputs = MODEL_INPUTS.map((key) => `${key} ${raw[key]}`).join(', ');
    const anyRaw = MODEL_INPUTS.some((key) => chosen[key] !== undefined);
    const disagrees = `car.raw does not agree with car.model: ${inputs} gives ${model.name} (model table row ${model.row}), but car.model is ${json(modelName)}.`;
    if (modelName === 'Undefined') {
        if (model.value !== 0) {
            ctx.error(
                anyRaw
                    ? disagrees
                    : `car.model "Undefined" needs car.raw values that match no row of the model table; the firmware has no raw set that stands for Undefined.`
            );
        }
    } else if (model.value === 0) {
        ctx.error(
            `car.raw (${inputs}) matches no row of the model table; the firmware would store Undefined and the GUI would show J36. Set car.model to "Undefined" if this is what you want.`
        );
    } else if (modelName !== undefined && model.name !== modelName) {
        ctx.error(disagrees);
    } else if (modelName === undefined && anyRaw) {
        ctx.warn(`car.raw gives ${model.name}; you can write "model": "${model.name}" instead.`);
    }
    if (modelName === undefined && !anyRaw) {
        ctx.defaulted.push('car.model');
    }
    return model;
}

// The destination table's answer for the raw numbers, checked against car.destination.
function deriveDestination(ctx, raw, chosen, destinationName) {
    const destination = tables.prioritizeDestination(raw);
    const inputs = `code ${raw.destinationCode}, canada ${raw.canada}, mexico ${raw.mexico}, brazil ${raw.brazil}`;
    if (destinationName !== undefined && destination.name !== destinationName) {
        const shown = destination.name || destination.registryName;
        ctx.error(
            `car.raw does not agree with car.destination: ${inputs} gives ${shown} (priority table row ${destination.row}), but car.destination is ${json(destinationName)}.`
        );
    } else if (!destination.name) {
        const code = raw.destinationCode;
        const result = code === destination.value ? '' : ` (result ${destination.value})`;
        ctx.warn(
            `car.raw.destinationCode ${code}${result} reaches the GUI as ${json(destination.guiString)}, as on the car. Destination-dependent screens behave as for an unknown market.`
        );
    }
    if (destinationName === undefined && !DESTINATION_INPUTS.some((k) => chosen[k] !== undefined)) {
        ctx.defaulted.push('car.destination');
    }
    return destination;
}

// Returns { steeringWheel, raw, model, destination }; model and destination are null after an error.
function checkCar(ctx) {
    const car = isObject(ctx.profile.car) ? ctx.profile.car : {};
    checkShape(ctx, ctx.profile.car, 'car', SHAPES.car);
    const modelName = checkModelName(ctx, car.model);
    const destinationName = checkDestinationName(ctx, car.destination);
    const steeringWheel = checkFields(ctx, 'car')['car.steeringWheel'];
    const errorsBefore = ctx.errors.length;
    const numbers = checkRawNumbers(ctx, car);
    const rawValid = ctx.errors.length === errorsBefore;
    const raw = resolveRaw(ctx, numbers, modelName, destinationName);
    return {
        steeringWheel,
        raw,
        model:
            rawValid && modelName !== null
                ? deriveModel(ctx, raw, numbers.chosen, modelName)
                : null,
        destination:
            rawValid && destinationName !== null
                ? deriveDestination(ctx, raw, numbers.chosen, destinationName)
                : null
    };
}

// ---- equipment ----

// Words that people write as an equipment item although the profile keeps them elsewhere.
const ITEM_ELSEWHERE = [
    [['bose', 'audio'], 'Bose is a signal: set signals.bose.'],
    [
        ['carplay', 'androidauto', 'carplayandroidauto'],
        'CarPlay and Android Auto belong to the head unit: set headUnit.carPlayAndroidAuto.'
    ],
    [
        ['wirelesscarplay', 'wcp'],
        'Wireless CarPlay belongs to the head unit: set headUnit.wirelessCarPlay.'
    ],
    [
        ['navigation', 'navi', 'sdcard', 'navigationcard'],
        'The navigation card belongs to the head unit: set headUnit.navigationCard.'
    ],
    [
        ['hud', 'headupdisplay', 'distanceunit', 'temperatureunit', 'units'],
        'The HUD and the unit rows are set in signals.hud and signals.units.'
    ],
    [['tsr', 'trafficsignrecognition'], 'Traffic sign recognition is set in signals.tsr.'],
    [
        ['cd', 'dvd', 'cdplayer', 'disc', 'discdrive'],
        'The CD/DVD unit is set in signals.cdDvdUnit.dvdConfigStatus.'
    ],
    [['ignition'], 'The ignition is set in signals.ignition.'],
    [
        ['newbsm', 'newbsm_support'],
        'The newer blind spot monitor is a capability, not equipment; set signals.newBsm.'
    ],
    [
        ['blindspot', 'blindspotmonitor', 'bsmsystem'],
        'The blind spot monitor is the item "BSM"; its newer kind is signals.newBsm.'
    ]
];

function unknownItemText(item) {
    const base = item.endsWith('_Installed') ? item.slice(0, -'_Installed'.length) : item;
    if (base !== item && tables.EQUIPMENT.has(base)) {
        return `unknown item ${json(item)}. Write item names without "_Installed": ${json(base)}.`;
    }
    const key = base.toLowerCase().replace(/[\s_-]/g, '');
    const elsewhere = ITEM_ELSEWHERE.find(([words]) => words.includes(key));
    return `unknown item ${json(item)}. ${elsewhere ? elsewhere[1] : 'The items are listed in docs/vehicle-configuration.md.'}`;
}

// The items that no single configuration of the car can have together.
function checkCombinations(ctx, seen) {
    for (const flag of tables.flags.items) {
        const chosen = (flag.variants || []).map((v) => v.item).filter((item) => seen.has(item));
        if (chosen.length > 1) {
            ctx.error(
                `equipment: ${chosen.map(json).join(' and ')} exclude each other (one ${flag.message.replace(/_Installed$/, '')} entry variant).`
            );
        }
    }
    for (const family of tables.FAMILIES) {
        const chosen = family.items.filter((item) => seen.has(item)).sort();
        if (!family.sets.some((set) => set.join(',') === chosen.join(','))) {
            const first = chosen[0];
            const possible = family.sets
                .filter((set) => set.includes(first))
                .map(setText)
                .join(', ');
            ctx.error(
                `equipment: ${setText(chosen)} cannot be fitted together: ${family.text}. Possible sets with ${first}: ${possible}.`
            );
        }
    }
}

function checkEquipment(ctx) {
    const { equipment } = ctx.profile;
    if (equipment === undefined) {
        ctx.defaulted.push('equipment');
        return [...start('equipment')];
    }
    if (!Array.isArray(equipment)) {
        ctx.error(`equipment must be a list of item names, got ${json(equipment)}.`);
        return [];
    }
    const seen = new Set();
    for (const item of equipment) {
        if (typeof item !== 'string') {
            ctx.error(`equipment: item must be a string, got ${json(item)}.`);
        } else if (seen.has(item)) {
            ctx.error(`equipment: item ${json(item)} is listed more than once.`);
        } else if (!tables.EQUIPMENT.has(item)) {
            ctx.error(`equipment: ${unknownItemText(item)}`);
        } else {
            seen.add(item);
        }
    }
    checkCombinations(ctx, seen);
    return [...seen];
}

// ---- signals ----

function checkSignals(ctx, equipment) {
    checkShape(ctx, ctx.profile.signals, 'signals', SHAPES.signals);
    const v = checkFields(ctx, 'signals');
    const hudType = v['signals.hud.type'];
    if (hudType !== null && v['signals.hud.installed'] === false) {
        ctx.warn(
            `signals.hud.type is ${json(hudType)} but signals.hud.installed is false. The speed limit rules read the type even without a HUD; leave signals.hud.type out unless the car reports a type.`
        );
    }
    if (v['signals.cdDvdUnit.dvdConfigStatus'] === 'DVD_EQUIPPED') {
        ctx.warn(
            'signals.cdDvdUnit.dvdConfigStatus "DVD_EQUIPPED": the DVD player is not emulated; the unit behaves as "DVD_NOT_EQUIPPED" (the firmware makes the CD available for both).'
        );
    }
    if (v['signals.newBsm'] === true && !equipment.includes('BSM')) {
        ctx.warn('signals.newBsm has an effect only with the equipment item BSM.');
    }
    const phone = {};
    for (const [path, value] of Object.entries(v)) {
        if (path.startsWith('signals.phone.')) {
            phone[path.slice('signals.phone.'.length)] = value;
        }
    }
    return {
        hud: { installed: v['signals.hud.installed'], type: hudType },
        tsr: { status: v['signals.tsr.status'], mode: v['signals.tsr.mode'] },
        cdDvdUnit: { dvdConfigStatus: v['signals.cdDvdUnit.dvdConfigStatus'] },
        newBsm: v['signals.newBsm'],
        bose: v['signals.bose'],
        units: {
            distanceSelectable: v['signals.units.distanceSelectable'],
            temperatureSelectable: v['signals.units.temperatureSelectable']
        },
        ignition: v['signals.ignition'],
        phone
    };
}

// ---- head unit ----

// The USB hub scheme: given as a number, or by carPlayAndroidAuto (true is scheme 4, false 0).
function checkHubScheme(ctx, given) {
    if (given.carPlayAndroidAuto !== undefined && given.usbHubScheme !== undefined) {
        ctx.error(
            'headUnit.carPlayAndroidAuto and headUnit.usbHubScheme exclude each other: write one of them (carPlayAndroidAuto true is hub scheme 4, false is scheme 0).'
        );
        return 0;
    }
    if (given.usbHubScheme === undefined) {
        return checkField(ctx, { path: 'headUnit.carPlayAndroidAuto' })
            ? SCHEME_WITH_PROJECTION
            : 0;
    }
    const scheme = given.usbHubScheme;
    if (!HUB_SCHEMES.some((entry) => entry.value === scheme)) {
        const never = tables.hardware.neverProduced.includes(scheme)
            ? ': the firmware never produces scheme 3'
            : '';
        ctx.error(
            `headUnit.usbHubScheme ${json(scheme)} is not allowed${never}. Allowed: ${HUB_SCHEMES.map((entry) => entry.value).join(', ')} (4 makes CarPlay and Android Auto available; 0, 1 and 2 do not).`
        );
        return 0;
    }
    return scheme;
}

function checkHeadUnit(ctx) {
    checkShape(ctx, ctx.profile.headUnit, 'headUnit', SHAPES.headUnit);
    const given = isObject(ctx.profile.headUnit) ? ctx.profile.headUnit : {};
    const usbHubScheme = checkHubScheme(ctx, given);
    const v = checkFields(ctx, 'headUnit');
    const wirelessCarPlay = v['headUnit.wirelessCarPlay'];
    if (wirelessCarPlay === true && usbHubScheme !== SCHEME_WITH_PROJECTION) {
        ctx.warn(
            'headUnit.wirelessCarPlay has an effect only with headUnit.carPlayAndroidAuto true (hub scheme 4).'
        );
    }
    return {
        usbHubScheme,
        wirelessCarPlay,
        navigationCard: v['headUnit.navigationCard']
    };
}

// ---- derived values ----

// "; set car.micType to 1" for the single change of an audio tuning input that gives a row.
function dspAdvice(input) {
    const choices = [];
    for (const key of ['micType', 'dspMic', 'roofType']) {
        const { min, max } = RAW_INPUTS.get(key);
        for (let value = min; value <= max; value++) {
            const found = tables.selectDsp({ ...input, [key]: value });
            if (value !== input[key] && found.matched) {
                choices.push(`${rawPath(key)} to ${value}`);
            }
        }
    }
    return choices.length > 0 ? `; set ${choices.slice(0, 3).join(' or ')}` : '';
}

function deriveDsp(ctx, { raw, model, signals }, dspFileExists) {
    const bose = signals.bose ? 1 : 0;
    const input = {
        bose,
        modelValue: model.value,
        dspMic: raw.dspMic,
        micType: raw.micType,
        roofType: raw.roofType,
        vehiclePic: raw.vehiclePic
    };
    const dsp = tables.selectDsp(input, dspFileExists);
    if (!dsp.matched) {
        ctx.warn(
            `no audio tuning row for ${model.name}, ${bose ? 'Bose' : 'no Bose'}, dspMic ${raw.dspMic}, micType ${raw.micType}, roofType ${raw.roofType}${dspAdvice(input)}. On the car the link of /data/dsp.xml stays as it was (${dsp.file} on a new unit); this has no visible effect in the emulator.`
        );
    }
    if (dsp.missingFile) {
        ctx.warn(
            `the audio tuning file ${dsp.missingFile} is missing; the firmware uses ${dsp.file} instead.`
        );
    }
    return dsp;
}

// The normalised profile, the raw numbers and the values the firmware's tables derive.
function build(ctx, parts, dspFileExists) {
    const { top, car, equipment, signals, headUnit } = parts;
    const { raw, model, destination } = car;
    const hubScheme = HUB_SCHEMES.find((s) => s.value === headUnit.usbHubScheme);
    const hud = signals.hud;
    const hudTypeEntry = HUD_TYPES.find((t) => t.name === hud.type);
    const cdDvd = CD_DVD_STATUS.find((t) => t.name === signals.cdDvdUnit.dvdConfigStatus);
    const wirelessAvailable =
        headUnit.wirelessCarPlay && headUnit.usbHubScheme === SCHEME_WITH_PROJECTION;
    const items = Object.fromEntries(ITEM_NAMES.map((item) => [item, equipment.includes(item)]));
    return {
        profile: {
            ...top,
            car: {
                model: model.name,
                destination: destination.name,
                steeringWheel: car.steeringWheel
            },
            equipment: [...equipment],
            signals,
            headUnit: {
                carPlayAndroidAuto: hubScheme.carPlayAndroidAutoAvailable,
                usbHubScheme: headUnit.usbHubScheme,
                wirelessCarPlay: headUnit.wirelessCarPlay,
                navigationCard: headUnit.navigationCard
            }
        },
        raw: {
            ...raw,
            steeringWheel: STEERING.find((s) => s.name === car.steeringWheel).raw,
            hudInstalled: hud.installed ? 1 : 0,
            hudType: hudTypeEntry ? hudTypeEntry.raw : null,
            tsrStatus: TSR_STATUS.find((t) => t.name === signals.tsr.status).raw,
            tsrMode: TSR_MODES.find((t) => t.name === signals.tsr.mode).raw,
            cdDvdConfigStatus: cdDvd.raw,
            newBsm: signals.newBsm ? 1 : 0,
            bose: signals.bose ? 1 : 0,
            usbHubScheme: headUnit.usbHubScheme
        },
        derived: {
            model,
            destination,
            dsp: deriveDsp(ctx, { raw, model, signals }, dspFileExists),
            installed: { ...tables.installedMasks(equipment, signals.units), items },
            // The GUI value of the message TSRMode: raw mode 0 is sent as "UNKNOWN UIA_TSR_Mode".
            // What the CD/DVD unit's configuration status makes of the CD item (svcjcicd.so SetConfigStatus).
            cdDvdUnit: {
                configStatus: cdDvd.name,
                label: cdDvd.label,
                cdAvailable: cdDvd.cdAvailable,
                dvdCapable: cdDvd.dvdCapable
            },
            tsrModeForGui: TSR_MODES.find((t) => t.name === signals.tsr.mode).sentToGui,
            headUnit: {
                statusMenuVisible: tables.hardware.statusMenuVisible.rows[headUnit.usbHubScheme],
                usbHubLabel: hubScheme.label,
                carPlayAndroidAutoAvailable: hubScheme.carPlayAndroidAutoAvailable,
                wirelessCarPlayAvailable: wirelessAvailable
            }
        }
    };
}

function validateProfile(profile, { label = 'profile', fileName = null, dspFileExists } = {}) {
    const ctx = makeContext(profile, label);
    const failed = () => ({
        errors: ctx.errors,
        warnings: ctx.warnings,
        defaulted: ctx.defaulted,
        profile: null,
        raw: null,
        derived: null
    });
    if (!isObject(profile)) {
        ctx.error(`the profile must be a JSON object, got ${json(profile)}.`);
        return failed();
    }
    const top = checkTopLevel(ctx, fileName);
    const car = checkCar(ctx);
    const equipment = checkEquipment(ctx);
    const signals = checkSignals(ctx, equipment);
    const headUnit = checkHeadUnit(ctx);
    ctx.defaulted.sort((a, b) => FIELD_ORDER.indexOf(a) - FIELD_ORDER.indexOf(b));
    if (ctx.errors.length > 0) {
        return failed();
    }
    const built = build(ctx, { top, car, equipment, signals, headUnit }, dspFileExists);
    return {
        errors: ctx.errors,
        warnings: ctx.warnings,
        defaulted: ctx.defaulted,
        ...built
    };
}

module.exports = { validateProfile };
