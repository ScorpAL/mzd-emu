const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { validateProfile } = require('./validate');

const FILE = 'profiles/my-car.json';

function check(profile) {
    return validateProfile(profile, { label: FILE, fileName: 'my-car' });
}

const BOOLEAN_FIELDS = [
    ['signals.hud.installed', { hud: { installed: 'yes' } }],
    ['signals.bose', { bose: 'On' }],
    ['signals.newBsm', { newBsm: 'On' }],
    ['signals.ignition', { ignition: 'on' }],
    ['signals.units.distanceSelectable', { units: { distanceSelectable: 1 } }],
    ['signals.units.temperatureSelectable', { units: { temperatureSelectable: 1 } }],
    ['signals.phone.bluetoothConnected', { phone: { bluetoothConnected: 'On' } }],
    ['signals.phone.carPlayConnected', { phone: { carPlayConnected: 'On' } }],
    ['signals.phone.carPlaySettings', { phone: { carPlaySettings: 'On' } }],
    ['signals.phone.androidAutoConnected', { phone: { androidAutoConnected: 'On' } }],
    ['signals.phone.androidAutoSettings', { phone: { androidAutoSettings: 'On' } }]
];

// Profiles with exactly one error, and a stable fragment of its message (the path or the advice;
// the exact wording is not the point).
const ONE_ERROR = [
    // top level and shape
    [{ name: 5 }, 'name must be a string, got 5'],
    [{ description: ['x'] }, 'description must be a string'],
    [{ singals: {} }, 'unknown key "singals" at the top level. Allowed: name, description, car,'],
    [
        { firmware: { region: 1 } },
        'The region is read from jci/settings/configurations/maz_cmu-root.xml'
    ],
    [{ car: { modle: 'J78A' } }, 'unknown key "modle" in car. Allowed: model, destination,'],
    [
        { signals: { hud: { typ: null } } },
        'unknown key "typ" in signals.hud. Allowed: installed, type.'
    ],
    [{ car: 5 }, 'car must be an object, got 5. Example: { "model": "J72A"'],
    [{ signals: { hud: true } }, 'signals.hud must be an object, got true. Example:'],
    // car
    [{ car: { model: 'CX-5' } }, 'car.model "CX-5" is not allowed. Allowed: Undefined, J36,'],
    [{ car: { model: 'j78a' } }, 'car.model "j78a" is not allowed'],
    [{ car: { model: 5 } }, 'car.model must be a string'],
    [{ car: { model: 'J03F' } }, 'car.model "J03F" can never occur'],
    [{ car: { model: 'J03W' } }, 'car.model "J03W" can never occur'],
    [
        { car: { destination: 'UK' } },
        'The GUI never receives "UK"; a raw code can be set in car.raw.destinationCode'
    ],
    [
        { car: { destination: 'XX' } },
        'car.destination "XX" is not allowed. Allowed: JP (Japan), NA (North America), EU (Europe),'
    ],
    [
        { car: { steeringWheel: 'right' } },
        'car.steeringWheel "right" is not allowed. Allowed: LHD, RHD.'
    ],
    [{ car: { raw: { brand: 3 } } }, 'car.raw.brand 3 is out of range 7..9.'],
    [{ car: { micType: '1' } }, 'car.micType must be an integer, got "1".'],
    [{ car: { micType: 1.5 } }, 'car.micType must be an integer, got 1.5.'],
    [{ car: { micType: Infinity } }, 'car.micType must be an integer, got Infinity.'],
    [{ car: { raw: { vehicleType: 91 } } }, 'matches no row of the model table'],
    [
        { car: { model: 'J78A', raw: { vehicleType: 114, cmuType: 3 } } },
        'car.raw does not agree with car.model: vehicleType 114, brand 7, vehiclePic 0, cmuType 3 gives J72A (model table row 25), but car.model is "J78A".'
    ],
    [
        { car: { model: 'Undefined' } },
        'car.model "Undefined" needs car.raw values that match no row'
    ],
    [
        { car: { model: 'Undefined', raw: { vehicleType: 114, cmuType: 3 } } },
        'but car.model is "Undefined"'
    ],
    [
        { car: { destination: 'CA', raw: { mexico: 1 } } },
        'car.raw does not agree with car.destination: code 2, canada 1, mexico 1, brazil 0 gives MX (priority table row 3), but car.destination is "CA".'
    ],
    // equipment
    [
        { equipment: ['BSM_Installed'] },
        'unknown item "BSM_Installed". Write item names without "_Installed": "BSM".'
    ],
    [{ equipment: ['Hud'] }, 'set in signals.hud and signals.units'],
    [{ equipment: ['NewBSM'] }, 'set signals.newBsm'],
    [{ equipment: ['Bose'] }, 'set signals.bose'],
    [{ equipment: ['CarPlay'] }, 'set headUnit.carPlayAndroidAuto'],
    [{ equipment: ['WirelessCarPlay'] }, 'set headUnit.wirelessCarPlay'],
    [{ equipment: ['Navigation'] }, 'set headUnit.navigationCard'],
    [{ equipment: ['BlindSpot'] }, 'the item "BSM"; its newer kind is signals.newBsm'],
    [{ equipment: ['TSR'] }, 'signals.tsr'],
    [{ equipment: ['Sunroof'] }, 'The items are listed in docs/vehicle-configuration.md.'],
    [
        { equipment: ['AHBC', 'HBC'] },
        'equipment: {AHBC, HBC} cannot be fitted together: one camera configuration code pair (FSC and LKA) decides LDW, HBC, AHBC, LAS, MRCC. Possible sets with AHBC: {AHBC}, {AHBC, LAS},'
    ],
    [
        { equipment: ['FOW', 'SBS'] },
        'equipment: {FOW, SBS} cannot be fitted together: one radar configuration code (PCS/MRCC)'
    ],
    [{ equipment: ['MRCC'] }, 'equipment: {MRCC} cannot be fitted together'],
    [{ equipment: ['SCBS', 'SCBS_J36IPM'] }, '"SCBS" and "SCBS_J36IPM" exclude each other'],
    [{ equipment: ['DA', 'DA'] }, 'equipment: item "DA" is listed more than once.'],
    [{ equipment: [5] }, 'equipment: item must be a string, got 5.'],
    [{ equipment: 'DA' }, 'equipment must be a list of item names, got "DA".'],
    // signals
    ...BOOLEAN_FIELDS.map(([path, signals]) => [{ signals }, `${path} must be true or false`]),
    [
        { signals: { hud: { type: 'WHUD' } } },
        'signals.hud.type "WHUD" is not allowed. Allowed: null, CHUD_mono, CHUD_color, WHUD_color.'
    ],
    [
        { signals: { tsr: { status: 'TSR_On' } } },
        'signals.tsr.status "TSR_On" is not allowed. Allowed: TSR_Disabled, TSR_Enabled.'
    ],
    [
        { signals: { tsr: { mode: 'TSR_Euro' } } },
        'signals.tsr.mode "TSR_Euro" is not allowed. Allowed: TSR_Default, TSR_New, TSR_Euro_NCAP.'
    ],
    // head unit
    [
        { headUnit: { usbHubScheme: 3 } },
        'the firmware never produces scheme 3. Allowed: 0, 1, 2, 4'
    ],
    [
        { headUnit: { usbHubScheme: 'Clarion MY15' } },
        'headUnit.usbHubScheme "Clarion MY15" is not allowed. Allowed: 0, 1, 2, 4'
    ],
    [
        { headUnit: { carPlayAndroidAuto: true, usbHubScheme: 4 } },
        'headUnit.carPlayAndroidAuto and headUnit.usbHubScheme exclude each other'
    ],
    [
        { headUnit: { navigationCard: 'On' } },
        'headUnit.navigationCard must be true or false, got "On".'
    ],
    // null is no value, except for signals.hud.type
    ...[
        { signals: { bose: null } },
        { signals: { hud: { installed: null } } },
        { signals: { tsr: { status: null } } },
        { car: { model: null } },
        { car: { destination: null } },
        { car: { steeringWheel: null } },
        { headUnit: { wirelessCarPlay: null } },
        { headUnit: { carPlayAndroidAuto: null } }
    ].map((profile) => [profile, FILE])
];

// Profiles that load, and the warnings they give.
const WARNINGS = [
    [
        { signals: { hud: { installed: false, type: 'WHUD_color' } } },
        ['signals.hud.type is "WHUD_color" but signals.hud.installed is false']
    ],
    [{ signals: { hud: { type: 'CHUD_color' } } }, ['signals.hud.type is "CHUD_color" but']],
    [
        { signals: { newBsm: true } },
        ['signals.newBsm has an effect only with the equipment item BSM']
    ],
    [{ signals: { newBsm: true }, equipment: ['BSM'] }, []],
    [
        { headUnit: { wirelessCarPlay: true } },
        ['headUnit.wirelessCarPlay has an effect only with headUnit.carPlayAndroidAuto true']
    ],
    [{ headUnit: { carPlayAndroidAuto: true, wirelessCarPlay: true } }, []],
    [
        { car: { raw: { destinationCode: 4 } } },
        [
            'car.raw.destinationCode 4 reaches the GUI as "UNKNOWN UIA_SYSSETTINGS_Destination", as on the car'
        ]
    ],
    // The firmware turns code 9 with Brazil 1 into 11, a value the GUI does not know.
    [
        { car: { raw: { destinationCode: 9, brazil: 1 } } },
        ['car.raw.destinationCode 9 (result 11) reaches the GUI as "UNKNOWN']
    ],
    [
        { car: { model: 'J78A' }, signals: { bose: true } },
        [
            'no audio tuning row for J78A, Bose, dspMic 0, micType 0, roofType 0; set car.micType to 1 or car.dspMic to 1.'
        ]
    ],
    [
        {
            car: { raw: { vehicleType: 120, brand: 7, vehiclePic: 0, cmuType: 3 }, micType: 1 },
            signals: { bose: true }
        },
        ['car.raw gives J78A; you can write "model": "J78A" instead.']
    ],
    [
        {
            car: {
                model: 'J72A',
                destination: 'EU',
                micType: 1,
                raw: { vehicleType: 114, destinationCode: 3 }
            }
        },
        []
    ]
];

describe('the profile validator', () => {
    describe('refuses', () => {
        for (const [profile, fragment] of ONE_ERROR) {
            it(`${JSON.stringify(profile)}`, () => {
                const { errors, profile: result } = check(profile);
                assert.equal(errors.length, 1, errors.join('\n'));
                assert.ok(errors[0].startsWith(`${FILE}: `), errors[0]);
                assert.ok(errors[0].includes(fragment), errors[0]);
                assert.equal(result, null);
            });
        }

        it('a profile that is not an object', () => {
            assert.deepEqual(check([]).errors, [
                `${FILE}: the profile must be a JSON object, got [].`
            ]);
        });

        it('every problem at once, with no derived values', () => {
            const result = check({
                car: { model: 'J03F', destination: 'UK' },
                equipment: ['AHBC', 'HBC'],
                headUnit: { usbHubScheme: 3 }
            });
            assert.equal(result.errors.length, 4);
            assert.equal(result.derived, null);
        });
    });

    describe('warns', () => {
        for (const [profile, fragments] of WARNINGS) {
            it(`${JSON.stringify(profile)}`, () => {
                const result = check(profile);
                assert.deepEqual(result.errors, []);
                assert.equal(result.warnings.length, fragments.length, result.warnings.join('\n'));
                fragments.forEach((fragment, i) => {
                    assert.ok(result.warnings[i].startsWith(`${FILE}: warning: `));
                    assert.ok(result.warnings[i].includes(fragment), result.warnings[i]);
                });
            });
        }
    });

    describe('accepts', () => {
        it('Undefined only with raw numbers that match no row', () => {
            const result = check({ car: { model: 'Undefined', raw: { vehicleType: 91 } } });
            assert.deepEqual(result.errors, []);
            assert.equal(result.derived.model.name, 'Undefined');
            assert.equal(result.derived.model.guiString, 'SETTINGS_VehicleModelType_J36');
            assert.equal(result.derived.dsp.matched, false);
        });

        it('a destination code with no GUI name', () => {
            const result = check({ car: { raw: { destinationCode: 4 } } });
            assert.equal(result.profile.car.destination, null);
            assert.equal(result.derived.destination.registryName, 'UK');
        });

        it('"type": null as the not-received HUD type', () => {
            const result = check({ signals: { hud: { installed: true, type: null } } });
            assert.deepEqual(result.errors, []);
            assert.equal(result.raw.hudType, null);
        });

        it('the three door lock lists together and any set of independent items', () => {
            const result = check({
                equipment: ['AutoDoorLockAT', 'AutoDoorLockMT', 'AutoDoorLockAT6', 'DA', 'TVM']
            });
            assert.deepEqual(result.errors, []);
            assert.equal(result.derived.installed.items.AutoDoorLockMT, true);
        });

        it('the hub schemes 0, 1, 2 and 4 with their firmware labels', () => {
            for (const [label, scheme] of [
                ['undefined', 0],
                ['Desay MY14', 1],
                ['Desay MY15', 2],
                ['Clarion MY15', 4]
            ]) {
                const result = check({ headUnit: { usbHubScheme: scheme } });
                assert.deepEqual(result.errors, []);
                assert.equal(result.profile.headUnit.usbHubScheme, scheme);
                assert.equal(result.profile.headUnit.carPlayAndroidAuto, scheme === 4);
                assert.equal(result.derived.headUnit.usbHubLabel, label);
            }
        });

        it('carPlayAndroidAuto true as hub scheme 4 and false as scheme 0', () => {
            assert.equal(check({ headUnit: { carPlayAndroidAuto: true } }).raw.usbHubScheme, 4);
            const off = check({ headUnit: { carPlayAndroidAuto: false } });
            assert.equal(off.raw.usbHubScheme, 0);
            assert.deepEqual(
                off.defaulted.filter((path) => path.startsWith('headUnit')),
                ['headUnit.wirelessCarPlay', 'headUnit.navigationCard']
            );
        });

        it('wireless CarPlay as available only with scheme 4', () => {
            const available = (headUnit) =>
                check({ headUnit }).derived.headUnit.wirelessCarPlayAvailable;
            assert.equal(available({ carPlayAndroidAuto: true, wirelessCarPlay: true }), true);
            assert.equal(available({ usbHubScheme: 2, wirelessCarPlay: true }), false);
        });
    });

    describe('the CD/DVD unit (signals.cdDvdUnit.dvdConfigStatus)', () => {
        const status = (dvdConfigStatus) => check({ signals: { cdDvdUnit: { dvdConfigStatus } } });

        it('is not connected when the profile says nothing (the firmware start value)', () => {
            const result = check({});
            assert.equal(result.profile.signals.cdDvdUnit.dvdConfigStatus, 'DEVICE_NOT_CONNECTED');
            assert.ok(result.defaulted.includes('signals.cdDvdUnit.dvdConfigStatus'));
            assert.deepEqual(result.derived.cdDvdUnit, {
                configStatus: 'DEVICE_NOT_CONNECTED',
                label: 'VBS_DVD_CONFIG_STATUS_NO_DEVICE_CONNECTED',
                cdAvailable: false,
                dvdCapable: false
            });
        });

        it('knows the three states of the unit with their firmware numbers', () => {
            for (const [name, raw, cdAvailable, dvdCapable] of [
                ['DVD_NOT_EQUIPPED', 0, true, false],
                ['DVD_EQUIPPED', 1, true, true],
                ['DEVICE_NOT_CONNECTED', 2, false, false]
            ]) {
                const result = status(name);
                assert.deepEqual(result.errors, [], name);
                assert.equal(result.raw.cdDvdConfigStatus, raw);
                assert.equal(result.derived.cdDvdUnit.cdAvailable, cdAvailable);
                assert.equal(result.derived.cdDvdUnit.dvdCapable, dvdCapable);
            }
        });

        it('warns that a DVD unit is not emulated, and only then', () => {
            assert.match(status('DVD_EQUIPPED').warnings.join('\n'), /DVD player is not emulated/);
            assert.deepEqual(status('DVD_NOT_EQUIPPED').warnings, []);
        });

        it('refuses a value that is not one of the three, with the allowed list', () => {
            for (const bad of ['cd', 'CD', 0, true, null]) {
                const { errors } = status(bad);
                assert.equal(errors.length, 1, String(bad));
                assert.match(errors[0], /DVD_NOT_EQUIPPED, DVD_EQUIPPED, DEVICE_NOT_CONNECTED/);
            }
        });
    });

    describe('the raw numbers of a profile, written out by hand', () => {
        it('every non-default value maps to its firmware number', () => {
            const { errors, raw } = check({
                car: { model: 'J72A', destination: 'EU', steeringWheel: 'RHD', micType: 1 },
                signals: {
                    hud: { installed: true, type: 'WHUD_color' },
                    tsr: { status: 'TSR_Enabled', mode: 'TSR_Euro_NCAP' },
                    newBsm: true,
                    bose: true
                },
                headUnit: { carPlayAndroidAuto: true }
            });
            assert.deepEqual(errors, []);
            assert.deepEqual(raw, {
                vehicleType: 114,
                brand: 7,
                vehiclePic: 0,
                cmuType: 3,
                destinationCode: 3,
                canada: 0,
                mexico: 0,
                brazil: 0,
                dspMic: 0,
                micType: 1,
                roofType: 0,
                steeringWheel: 2,
                hudInstalled: 1,
                hudType: 2,
                tsrStatus: 1,
                tsrMode: 2,
                cdDvdConfigStatus: 2,
                newBsm: 1,
                bose: 1,
                usbHubScheme: 4
            });
        });

        it('the opposite values map to the other numbers', () => {
            const { errors, raw } = check({
                car: { model: 'J72A', steeringWheel: 'LHD', micType: 1 },
                signals: {
                    hud: { installed: false, type: 'CHUD_mono' },
                    tsr: { status: 'TSR_Disabled', mode: 'TSR_New' },
                    newBsm: false,
                    bose: false
                },
                headUnit: { usbHubScheme: 2 }
            });
            assert.deepEqual(errors, []);
            assert.deepEqual(
                [raw.steeringWheel, raw.hudInstalled, raw.hudType, raw.tsrStatus, raw.tsrMode],
                [1, 0, 0, 0, 1]
            );
            assert.deepEqual([raw.newBsm, raw.bose, raw.usbHubScheme], [0, 0, 2]);
            assert.equal(check({ signals: { hud: { type: 'CHUD_color' } } }).raw.hudType, 1);
        });
    });
});
