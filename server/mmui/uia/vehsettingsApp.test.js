const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const vehsettingsApp = require('./vehsettingsApp');
const settings = require('../services/settings');
const vehicleState = require('../services/vehicleState');
const { withProfile } = require('../../testing/vehicle');
const { createMockWs, contexts, messageOf, payloadOf } = require('../../testing/mockWs');
const { useCleanState, setBackStack, backStack } = require('../../testing/state');
const { useMockTimers } = require('../../testing/timers');
const { TABLE } = require('../services/settingsTable');

const app = vehsettingsApp;
const { dialogs } = app;
const current = settings.currentSettings;

// The msgIds a "send...State" function sends, in order.
function sentBy(send) {
    const ws = createMockWs();
    send(ws);
    return ws.messages.map((m) => m.msgId);
}

// The keys of a reset group, from the table.
function groupKeys(group) {
    return TABLE.filter((row) => row.groups.includes(group)).map((row) => row.key);
}

describe('vehsettingsApp', () => {
    useCleanState();

    describe('vehicle state', () => {
        it('reports installed features, capabilities, HUD type, navigation and ignition', () => {
            const ws = createMockWs();
            app.sendVehicleFeatureInstalled(ws);
            app.sendVehicleCapabilityState(ws);
            app.sendHudType(ws);
            app.sendNavigationAvailability(ws);
            app.sendIgnitionStatus(ws);

            assert.ok(ws.messages.length > 10);
            assert.ok(messageOf(ws, 'HudType'));
            assert.ok(messageOf(ws, 'NAVIEquipped'));
            assert.equal(payloadOf(ws, 'IgnitionStatus').evData, 1);
            assert.equal(payloadOf(ws, 'HudType').evData, 'WHUD_color');
            assert.equal(payloadOf(ws, 'NAVIEquipped').evData, 'On');
        });
    });

    describe('the configuration messages of the car', () => {
        const sent = (send) => {
            const ws = createMockWs();
            send(ws);
            return ws;
        };

        it('GetParkingSensor is not sent while the 360 view monitor (TVM) is installed', () => {
            assert.equal(vehicleState.current().derived.installed.items.TVM, true);
            assert.equal(messageOf(sent(app.sendSafetyState), 'GetParkingSensor'), undefined);

            withProfile({ equipment: { remove: ['TVM'] } });
            const ws = sent(app.sendSafetyState);
            assert.equal(
                payloadOf(ws, 'GetParkingSensor').parkingSensorSetting,
                current.parkingSensor
            );
        });

        it('the other safety messages are still sent with TVM installed', () => {
            const ws = sent(app.sendSafetyState);
            assert.ok(messageOf(ws, 'GetSBS'));
            assert.ok(messageOf(ws, 'BSMSystem_Status'));
        });

        it('ParkingSensor_Installed keeps its own payload shape', () => {
            let ws = sent(app.sendVehicleFeatureInstalled);
            assert.equal(payloadOf(ws, 'ParkingSensor_Installed').parkingSensorConfig, 'Installed');
            withProfile({ equipment: { remove: ['ParkingSensor'] } });
            ws = sent(app.sendVehicleFeatureInstalled);
            assert.equal(
                payloadOf(ws, 'ParkingSensor_Installed').parkingSensorConfig,
                'NOTInstalled'
            );
        });

        it('every flag message comes from the equipment list; the unit flags go to syssettings', () => {
            let ws = sent(app.sendVehicleFeatureInstalled);
            assert.equal(payloadOf(ws, 'LDWSSound_Installed').evData, 0);
            assert.equal(payloadOf(ws, 'AutoDoorLockAT6_Installed').evData, 1);
            assert.equal(payloadOf(ws, 'AutoDoorLockAT_Installed').evData, 0);
            assert.equal(messageOf(ws, 'DistanceUnit_Installed').uiaId, 'syssettings');
            assert.equal(messageOf(ws, 'Hud_Installed').uiaId, 'vehsettings');

            withProfile({ equipment: { add: ['LDWSSound'] } });
            ws = sent(app.sendVehicleFeatureInstalled);
            assert.equal(payloadOf(ws, 'LDWSSound_Installed').evData, 1);
        });

        it('a car that reports both door lock flags keeps both; the GUI picks AT6 before AT before MT', () => {
            withProfile({ equipment: { add: ['AutoDoorLockAT', 'AutoDoorLockMT'] } });
            const ws = sent(app.sendVehicleFeatureInstalled);
            for (const flag of ['AutoDoorLockAT6', 'AutoDoorLockAT', 'AutoDoorLockMT']) {
                assert.equal(payloadOf(ws, `${flag}_Installed`).evData, 1, flag);
            }
        });

        it('the blind spot monitor kind comes from signals.newBsm', () => {
            assert.equal(
                payloadOf(sent(app.sendVehicleCapabilityState), 'NewBSM_Support').evData,
                1
            );
            withProfile({ signals: { newBsm: false } });
            assert.equal(
                payloadOf(sent(app.sendVehicleCapabilityState), 'NewBSM_Support').evData,
                0
            );
        });

        it('TSR status and mode come from the signals; mode 0 is sent as the firmware sends it', () => {
            let ws = sent(app.sendVehicleCapabilityState);
            assert.equal(payloadOf(ws, 'TSRStatus').evData, 'TSR_Enabled');
            assert.equal(payloadOf(ws, 'TSRMode').evData, 'TSR_New');

            withProfile({ signals: { tsr: { status: 'TSR_Disabled', mode: 'TSR_Default' } } });
            ws = sent(app.sendVehicleCapabilityState);
            assert.equal(payloadOf(ws, 'TSRStatus').evData, 'TSR_Disabled');
            assert.equal(payloadOf(ws, 'TSRMode').evData, 'UNKNOWN UIA_TSR_Mode');
        });

        it('a HUD type that was not received sends no HudType message', () => {
            withProfile({ signals: { hud: { type: null } } });
            assert.equal(messageOf(sent(app.sendHudType), 'HudType'), undefined);
            withProfile({ signals: { hud: { type: 'CHUD_color' } } });
            assert.equal(payloadOf(sent(app.sendHudType), 'HudType').evData, 'CHUD_color');
        });

        it('the navigation card is reported as On or Off', () => {
            withProfile({ headUnit: { navigationCard: false } });
            assert.equal(
                payloadOf(sent(app.sendNavigationAvailability), 'NAVIEquipped').evData,
                'Off'
            );
        });

        it('the ignition is always sent, as 1 or 0, also when the profile leaves it out', () => {
            withProfile({ signals: { ignition: false } });
            assert.equal(payloadOf(sent(app.sendIgnitionStatus), 'IgnitionStatus').evData, 0);
            withProfile({ signals: { ignition: undefined } });
            assert.equal(payloadOf(sent(app.sendIgnitionStatus), 'IgnitionStatus').evData, 1);
        });

        it('the J36IPM entry variant of SCBS follows the equipment item', () => {
            assert.equal(
                payloadOf(sent(app.sendVehicleFeatureInstalled), 'SCBS_Installed').evData,
                4
            );
            withProfile({ equipment: { add: ['SCBS'], remove: ['SCBS_J36IPM'] } });
            assert.equal(
                payloadOf(sent(app.sendVehicleFeatureInstalled), 'SCBS_Installed').evData,
                2
            );
        });
    });

    describe('HUD', () => {
        it('the HUD state turns the numeric rotation into a Level_* label', () => {
            current.hudRotation = -2;
            const ws = createMockWs();
            app.sendHudState(ws);
            assert.equal(payloadOf(ws, 'GetHUDRotation').evData, 'Level_minus_2');
        });

        it('handleHudEvent saves simple HUD fields and reports unknown events', () => {
            const ws = createMockWs();
            assert.equal(
                app.handleHudEvent(ws, 'SetHudHeight', { payload: { evData: 5 } }),
                undefined
            );
            assert.equal(current.hudHeight, 5);

            const rotation = { payload: { evData: 'Level_plus_2' } };
            assert.equal(app.handleHudEvent(ws, 'SetHUDRotation', rotation), undefined);
            assert.equal(current.hudRotation, 2);

            assert.equal(app.handleHudEvent(ws, 'UnknownEvent', {}), false);
        });

        it('SelectDisplayInformation opens the HUD display information', () => {
            const ws = createMockWs();
            assert.equal(app.handleHudEvent(ws, 'SelectDisplayInformation', {}), true);
            assert.deepEqual(contexts(ws), ['HUDDisplayInformation']);
        });

        it('Reset asks first, and Yes restores every HUD default', () => {
            setBackStack(['vehsettings', 'HUDTab']);
            current.hudHeight = 3;
            current.hudDisplay = 0;

            const ws = createMockWs();
            app.handleGoHudReset(ws);
            assert.equal(dialogs.hudResetConfirmActive, true);
            app.handleHudResetYes(ws);

            assert.equal(current.hudHeight, 0);
            assert.equal(current.hudDisplay, 1);
            assert.equal(dialogs.hudResetConfirmActive, false);
            assert.equal(dialogs.hudResetProgressActive, false);
            assert.deepEqual(backStack(), ['HUDTab']);
        });

        it('Reset + No changes nothing', () => {
            setBackStack(['vehsettings', 'HUDTab']);
            current.hudHeight = 3;
            const ws = createMockWs();
            app.handleGoHudReset(ws);
            app.handleHudResetNo(ws);
            assert.equal(current.hudHeight, 3);
            assert.equal(dialogs.hudResetConfirmActive, false);
        });

        it('the display information reset restores the navigation and street defaults', () => {
            setBackStack(['vehsettings', 'HUDTab']);
            current.hudStreetInformation = 'Street_Off';
            const ws = createMockWs();
            app.handleDisplayInfoReset(ws);
            assert.equal(dialogs.hudDisplayInfoResetConfirmActive, true);
            app.handleDisplayInfoResetYes(ws);
            assert.equal(
                current.hudStreetInformation,
                settings.DEFAULT_SETTINGS.hudStreetInformation
            );
            assert.equal(
                current.hudNavigationScreen,
                settings.DEFAULT_SETTINGS.hudNavigationScreen
            );
            assert.equal(dialogs.hudDisplayInfoResetConfirmActive, false);
        });
    });

    describe('door lock and speed alarm', () => {
        it('the door lock state reports every cached value', () => {
            assert.deepEqual(sentBy(app.sendDoorLockState), [
                'GetAutoDoorLockAT6',
                'GetAutoDoorLockAT',
                'GetAutoDoorLockMT',
                'GetKeylessLockBeepVol',
                'GetAutoRelockTimer',
                'GetUnlockMode',
                'GetWalkAwayLock',
                'GetHandsFreeLiftgate'
            ]);
        });

        it('the speed alarm state reports Off as 1', () => {
            current.speedAlarmOnOff = 'SpeedAlarm_Off';
            const ws = createMockWs();
            app.sendSpeedAlarmState(ws);
            assert.equal(ws.messages[0].params.payload.evData, 1);
        });

        it('handleVehicleSettingsEvent saves door lock and speed alarm fields, and reports unknown events', () => {
            const ws = createMockWs();
            const set = (eventId, evData) =>
                app.handleVehicleSettingsEvent(ws, eventId, { payload: { evData } });
            assert.equal(set('SetWalkAwayLock', 'WalkAwayLock_On'), true);
            assert.equal(current.walkAwayLock, 'WalkAwayLock_On');
            assert.equal(set('SetSpeedAlarmOnOff', 'SpeedAlarm_On'), true);
            assert.equal(current.speedAlarmOnOff, 'SpeedAlarm_On');
            assert.equal(app.handleVehicleSettingsEvent(ws, 'UnknownEvent', {}), false);
        });

        it('the door lock reset restores every door lock default', () => {
            setBackStack(['vehsettings', 'VehicleSettingsTab']);
            current.walkAwayLock = 'WalkAwayLock_On';
            const ws = createMockWs();
            app.handleGoDoorLockReset(ws);
            assert.equal(dialogs.doorLockResetConfirmActive, true);
            app.handleDoorLockResetYes(ws);
            assert.equal(current.walkAwayLock, 'WalkAwayLock_Off');
            assert.equal(dialogs.doorLockResetConfirmActive, false);
            assert.deepEqual(backStack(), ['VehicleSettingsTab']);
        });
    });

    describe('safety', () => {
        it('the safety state reports normalized values', () => {
            current.bsmSystem = 'BSM_Weird';
            current.scbsMode = 'SBS_On';
            const ws = createMockWs();
            app.sendSafetyState(ws);
            assert.equal(payloadOf(ws, 'BSMSystem_Status').evData, 'BSM_On');
            assert.equal(payloadOf(ws, 'GetSCBS').evData, 'SCBS_On');
        });

        it('the J36IPM safety reset restores the J36IPM defaults', (t) => {
            const timers = useMockTimers(t);
            assert.equal(vehicleState.current().derived.installed.items.SCBS_J36IPM, true);
            setBackStack(['vehsettings', 'SafetyTab'], ['vehsettings', 'SBS_SCBS_J36IPM']);
            current.scbsMode = 'SCBS_Off';
            current.sbsBuzzerVolume = 'SBS_Vol_No_Alarm';
            current.sbsDistance = 'SCBSDistance_Long';
            const ws = createMockWs();
            app.handleGoSbsJ36IpmReset(ws);
            app.handleSbsJ36IpmResetYes(ws);
            timers.tick(800);
            assert.equal(current.scbsMode, 'SCBS_On');
            assert.equal(current.sbsBuzzerVolume, 'SBS_Vol_Big');
            assert.equal(current.sbsDistance, 'SCBSDistance_Middle');
            assert.equal(current.sbsMode, 'SBS_Off');
        });

        it('the plain SCBS safety reset restores the Off defaults', () => {
            withProfile({ equipment: { add: ['SCBS'], remove: ['SCBS_J36IPM'] } });
            setBackStack(['vehsettings', 'SafetyTab'], ['vehsettings', 'SBS_SCBS']);
            current.scbsMode = 'SCBS_On';
            current.sbsBuzzerVolume = 'SBS_Vol_Big';
            current.sbsDistance = 'SCBSDistance_Middle';
            app.handleGoSbsReset(createMockWs());
            app.handleSbsResetYes(createMockWs());
            assert.equal(current.scbsMode, 'SCBS_Off');
            assert.equal(current.sbsBuzzerVolume, 'SBS_Vol_No_Alarm');
            assert.equal(current.sbsDistance, 'SBS_Distance_Short');
        });

        it('Hud_Installed goes out as 0 when no HUD is installed', () => {
            withProfile({ signals: { hud: { installed: false } } });
            const ws = createMockWs();
            app.sendVehicleFeatureInstalled(ws);
            assert.equal(payloadOf(ws, 'Hud_Installed').evData, 0);
        });

        it('handleSafetySettingsEvent saves simple fields and reports unknown events', () => {
            const ws = createMockWs();
            const drss = { payload: { evData: 'DRSS_On' } };
            assert.equal(app.handleSafetySettingsEvent(ws, 'SetDRSS', drss), true);
            assert.equal(current.drssMode, 'DRSS_On');
            assert.equal(app.handleSafetySettingsEvent(ws, 'UnknownEvent', {}), false);
        });

        it('SetBSMBuzzerVolume saves the volume and refreshes the BSM state', () => {
            const ws = createMockWs();
            app.handleSafetySettingsEvent(ws, 'SetBSMBuzzerVolume', {
                payload: { evData: 'BSM_Vol_Middle' }
            });
            assert.equal(current.bsmBuzzerVolume, 'BSM_Vol_Middle');
            assert.ok(messageOf(ws, 'BSMSystem_Status'));
            assert.ok(messageOf(ws, 'GetBSMBuzzerVolume'));
        });

        it('SetBSMSystem toggles when the payload carries no explicit on/off', () => {
            current.bsmSystem = 'BSM_On';
            app.handleSafetySettingsEvent(createMockWs(), 'SetBSMSystem', {
                payload: { evData: 'toggle' }
            });
            assert.equal(current.bsmSystem, 'BSM_Off');
        });

        it('the DRSS reset restores the DRSS defaults at once', () => {
            setBackStack(['vehsettings', 'SafetyTab']);
            current.drssMode = 'DRSS_On';
            const ws = createMockWs();
            app.handleGoDRSSReset(ws);
            assert.equal(dialogs.drssResetConfirmActive, true);
            app.handleDrssResetYes(ws);
            assert.equal(current.drssMode, 'DRSS_Off');
            assert.equal(dialogs.drssResetConfirmActive, false);
        });

        it('the LAS reset restores the LAS/LDWS defaults after the progress delay', (t) => {
            const timers = useMockTimers(t);
            setBackStack(['vehsettings', 'SafetyTab'], ['vehsettings', 'LAS']);
            Object.assign(current, {
                lasIntervention: 'LAS_Intervention_On',
                ldwsSound: 'LDWS_Sound_Rumber'
            });

            const ws = createMockWs();
            app.handleGoLasReset(ws);
            app.handleLasResetYes(ws);
            assert.equal(dialogs.lasResetProgressActive, true);

            timers.tick(800);
            assert.equal(current.lasIntervention, settings.DEFAULT_SETTINGS.lasIntervention);
            assert.equal(current.ldwsSound, settings.DEFAULT_SETTINGS.ldwsSound);
            assert.equal(dialogs.lasResetProgressActive, false);
            assert.equal(backStack().at(-1), 'SafetyTab');
        });

        it('the Speed Limit Information screen follows the firmware rules', () => {
            for (const [hudType, model, tsrStatus, tsrMode, expected] of [
                ['WHUD_color', 'J78A', 'TSR_Disabled', 'TSR_Default', 'SLI'],
                ['WHUD_color', 'J72A', 'TSR_Disabled', 'TSR_Default', 'SLI_WHUD'],
                ['WHUD_color', 'J78A', 'TSR_Enabled', 'TSR_Default', 'SLI_WHUD'],
                ['WHUD_color', 'J78A', 'TSR_Disabled', 'TSR_New', 'SLI_WHUD'],
                ['CHUD_color', 'J78A', 'TSR_Disabled', 'TSR_Default', 'SLI_WHUD'],
                ['CHUD_mono', 'J78A', 'TSR_Disabled', 'TSR_Euro_NCAP', 'SLI_WHUD'],
                ['CHUD_mono', 'J78A', 'TSR_Enabled', 'TSR_Default', undefined],
                [null, 'J78A', 'TSR_Enabled', 'TSR_Default', undefined],
                [null, 'J78A', 'TSR_Enabled', 'TSR_New', 'SLI_WHUD']
            ]) {
                withProfile({
                    car: { model },
                    signals: { hud: { type: hudType }, tsr: { status: tsrStatus, mode: tsrMode } }
                });
                const ws = createMockWs();
                app.handleSelectSpeedLimitInfo(ws);
                assert.deepEqual(
                    contexts(ws),
                    expected ? [expected] : [],
                    [hudType, model, tsrStatus, tsrMode].join(' ')
                );
            }
        });
    });

    describe('turn signals and lighting', () => {
        it('the turn signal state, its events and its reset', () => {
            assert.deepEqual(sentBy(app.sendTurnSettingsState), [
                'Get3FlashTurnSignal',
                'GetTurnSignalIndicatorVolume'
            ]);

            const ws = createMockWs();
            app.handleTurnSettingsEvent(ws, 'Set3FlashTurnSignal', {
                payload: { evData: 'Three_Flash_On' }
            });
            assert.equal(current.threeFlashTurnSignal, 'Three_Flash_On');
            assert.equal(app.handleTurnSettingsEvent(ws, 'Unknown', {}), false);

            setBackStack(['vehsettings', 'VehicleSettingsTab']);
            app.handleGoTurnReset(ws);
            app.handleTurnResetYes(ws);
            assert.equal(current.threeFlashTurnSignal, 'Three_Flash_Off');
            assert.equal(dialogs.turnResetConfirmActive, false);
        });

        it('the lighting state, its events and its reset', () => {
            const sent = sentBy(app.sendLightingState);
            assert.ok(sent.includes('GetILB') && sent.includes('GetDRL'));

            const ws = createMockWs();
            const hbc = { payload: { evData: 'HBC_On' } };
            assert.equal(app.handleLightingSettingsEvent(ws, 'SetHBC', hbc), true);
            assert.equal(current.lightingHighBeamControl, 'HBC_On');
            assert.equal(app.handleLightingSettingsEvent(ws, 'Unknown', {}), false);

            setBackStack(['vehsettings', 'VehicleSettingsTab']);
            app.handleGoLightingReset(ws);
            app.handleLightingResetYes(ws);
            assert.equal(current.lightingHighBeamControl, 'HBC_Off');
            assert.equal(dialogs.lightingResetConfirmActive, false);
        });
    });

    describe('navigation', () => {
        it('the simple Go* handlers open their contexts', () => {
            for (const [handlerName, expected] of [
                ['handleGoSBS', 'SBS'],
                ['handleGoSBS_SCBS', 'SBS_SCBS'],
                ['handleGoFOW', 'FOW'],
                ['handleGoDoorLock', 'DoorLock'],
                ['handleGoUnlockMode', 'UnlockMode'],
                ['handleGoDoorLockMode', 'DoorLockMode'],
                ['handleGoKeylessLockBeepVol', 'KeylessLockBeepVol'],
                ['handleGoDoorRelockTime', 'DoorRelockTime'],
                ['handleGoTurnSettings', 'TurnSettings'],
                ['handleGoLighting', 'Lighting']
            ]) {
                const ws = createMockWs();
                app[handlerName](ws);
                assert.equal(contexts(ws)[0], expected, handlerName);
            }
        });
    });

    describe('the resets return exactly the keys of their group to the defaults', () => {
        const { DEFAULT_SETTINGS } = settings;

        // [handler, the group it resets, keys of its group]
        const RESETS = [
            ['handleDoorLockResetYes', 'doorLock'],
            ['handleTurnResetYes', 'turn'],
            ['handleLightingResetYes', 'lighting'],
            ['handleHudResetYes', 'hud'],
            ['handleDisplayInfoResetYes', 'hudDisplayInfo'],
            ['handleDrssResetYes', 'drss'],
            ['handleSbsResetYes', 'sbs'],
            ['handleFowResetYes', 'fow'],
            ['handleLdwsResetYes', 'ldws']
        ];

        // Every user setting but the language gets a value that is not its default.
        function disturb() {
            for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
                if (typeof value === 'string') {
                    current[key] = `${value}_changed`;
                } else if (typeof value === 'number') {
                    current[key] = value + 1;
                }
            }
        }

        for (const [handler, group] of RESETS) {
            it(`${handler} resets the ${group} group`, () => {
                // The test car has the J36 IPM variant, whose SBS reset has values of its own.
                withProfile({ equipment: { add: ['SCBS'], remove: ['SCBS_J36IPM'] } });
                setBackStack(['vehsettings', 'SafetyTab']);
                disturb();
                const before = structuredClone(current);
                app[handler](createMockWs());
                const keys = groupKeys(group);
                assert.ok(keys.length > 0, group);
                for (const key of Object.keys(DEFAULT_SETTINGS)) {
                    assert.deepEqual(
                        current[key],
                        keys.includes(key) ? DEFAULT_SETTINGS[key] : before[key],
                        `${group}: ${key}`
                    );
                }
            });
        }

        it('the Speed Limit and the LAS resets do the same after their progress delay', (t) => {
            const timers = useMockTimers(t);
            setBackStack(['vehsettings', 'SafetyTab']);
            disturb();
            app.handleSliResetYes(createMockWs());
            timers.tick(800);
            for (const key of groupKeys('sli')) {
                assert.deepEqual(current[key], DEFAULT_SETTINGS[key], key);
            }
            app.handleLasResetYes(createMockWs());
            timers.tick(800);
            for (const key of groupKeys('ldws')) {
                assert.deepEqual(current[key], DEFAULT_SETTINGS[key], key);
            }
        });

        it('the SBS reset of the J36 IPM profile uses the variant values of the table', () => {
            assert.equal(vehicleState.current().derived.installed.items.SCBS_J36IPM, true);
            disturb();
            app.handleSbsResetYes(createMockWs());
            assert.equal(current.scbsMode, 'SCBS_On');
            assert.equal(current.sbsDistance, 'SCBSDistance_Middle');
        });
    });
});
