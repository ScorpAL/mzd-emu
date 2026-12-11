const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const syssettingsApp = require('./syssettingsApp');
const settings = require('../services/settings');
const { withProfile } = require('../../testing/vehicle');
const {
    createMockWs,
    contexts,
    contextPaths,
    msgIds,
    messageOf,
    payloadOf
} = require('../../testing/mockWs');
const { useCleanState, setBackStack, backStack } = require('../../testing/state');
const { useMockTimers } = require('../../testing/timers');
const unitRestart = require('../services/unitRestart');
const clockOffset = require('../services/clockOffset');

const app = syssettingsApp;
const { dialogs } = app;
const current = settings.currentSettings;

// The msgIds a "send...State" function sends, in order.
function sentBy(send) {
    const ws = createMockWs();
    send(ws);
    return ws.messages.map((m) => m.msgId);
}

describe('syssettingsApp', () => {
    const fixture = useCleanState();

    describe('language', () => {
        it('Change Language opens the list and reports the active language', () => {
            const ws = createMockWs();
            app.handleSelectChangeLanguage(ws, 'syssettings');
            assert.deepEqual(contexts(ws), ['ChangeLanguage']);
            assert.ok(messageOf(ws, 'LanguageSupported'));
        });

        it('choosing a language stages it and asks for confirmation', () => {
            const ws = createMockWs();
            app.handleSelectLanguageConf(ws, { payload: { languageID: 'LANGS_FR_FRENCH' } });
            assert.equal(dialogs.pendingLanguageId, 'LANGS_FR_FRENCH');
            assert.equal(dialogs.languageConfActive, true);
            assert.deepEqual(contexts(ws), ['LanguageConf']);
        });

        it('Yes applies the language after the progress delay and returns to the list', (t) => {
            const timers = useMockTimers(t);
            setBackStack(['syssettings', 'ChangeLanguage'], ['syssettings', 'LanguageConf']);
            dialogs.pendingLanguageId = 'LANGS_DE_GERMAN';
            const ws = createMockWs();

            app.handleSetLanguage(ws, { payload: { languageID: 'LANGS_DE_GERMAN' } });
            assert.ok(contexts(ws).includes('LanguageChangeProgress'));

            timers.tick(900);
            assert.equal(settings.currentLanguageId, 'LANGS_DE_GERMAN');
            assert.ok(msgIds(ws).includes('LanguageChanged'));
            assert.deepEqual(backStack(), ['ChangeLanguage']);
            assert.equal(dialogs.pendingLanguageId, null);
            assert.equal(fixture.saves, 1);
        });

        it('No closes the confirmation without changing the language', () => {
            const before = settings.currentLanguageId;
            setBackStack(['syssettings', 'ChangeLanguage'], ['syssettings', 'LanguageConf']);
            dialogs.languageConfActive = true;
            app.handleLanguageConfNo(createMockWs());
            assert.equal(dialogs.languageConfActive, false);
            assert.deepEqual(backStack(), ['ChangeLanguage']);
            assert.equal(settings.currentLanguageId, before);
        });
    });

    describe('units', () => {
        it('time format, temperature and distance units are saved', () => {
            app.handleSetTimeFormat({ payload: { formatTime: 'hrs24' } });
            assert.equal(current.timeFormat, 'hrs24');
            app.handleSetUnitsTemperature({ payload: { unitsTemperature: 'Celsius' } });
            assert.equal(current.temperatureUnit, 'Celsius');
            app.handleSetUnitsDistance({ payload: { unitsDistance: 'Kilometers' } });
            assert.equal(current.distanceUnit, 'Kilometers');
            assert.equal(fixture.saves, 3);
        });
    });

    describe('display', () => {
        it('the display state reports the cached display fields', () => {
            assert.deepEqual(sentBy(app.sendDisplayState), [
                'DayNightMode',
                'Brightness',
                'Contrast',
                'DisplayOverTemperature'
            ]);
        });

        it('day/night mode, brightness and contrast are saved', () => {
            app.handleSetDisplayDayNight({ payload: { displayDayNightAuto: 'Night' } });
            assert.equal(current.displayDayNightMode, 'Night');
            app.handleSetDisplayBrightness({ payload: { brightnessValue: 5 } });
            assert.equal(current.displayBrightness, 5);
            app.handleSetDisplayContrast({ payload: { ContrastValue: -2 } });
            assert.equal(current.displayContrast, -2);
        });

        it('Reset asks first, and Yes restores the defaults', () => {
            setBackStack(['syssettings', 'DisplayTab']);
            Object.assign(current, {
                displayDayNightMode: 'Night',
                displayBrightness: 4,
                displayContrast: -3,
                timeFormat: 'hrs12'
            });
            const ws = createMockWs();
            app.handleDisplayReset(ws);
            assert.equal(dialogs.displayResetConfirmActive, true);

            app.handleDisplayResetYes(ws);
            const defaults = settings.DEFAULT_SETTINGS;
            assert.equal(current.displayDayNightMode, defaults.displayDayNightMode);
            assert.equal(current.displayBrightness, defaults.displayBrightness);
            assert.equal(current.displayContrast, defaults.displayContrast);
            assert.equal(current.timeFormat, 'hrs12', 'the display reset keeps the other settings');
            assert.deepEqual(backStack(), ['DisplayTab']);
        });

        it('Reset + No returns to the previous context without resetting', () => {
            current.displayBrightness = 9;
            setBackStack(['syssettings', 'DisplayTab'], ['syssettings', 'DisplaySettingsReset']);
            app.handleDisplayResetNo(createMockWs());
            assert.equal(dialogs.displayResetConfirmActive, false);
            assert.deepEqual(backStack(), ['DisplayTab']);
            assert.equal(current.displayBrightness, 9);
        });
    });

    describe('clock and devices', () => {
        it('the clock and devices states report their cached fields', () => {
            assert.deepEqual(sentBy(app.sendClockState), [
                'GPSSync',
                'TimeZone',
                'DayLightSavingsTime',
                'NaviStatus'
            ]);
            const devices = sentBy(app.sendDevicesState);
            assert.ok(devices.includes('AppleCarPlayAvailable'));
            assert.ok(devices.includes('AndroidAutoSettings'));
        });

        it('the devices state follows the USB hub scheme, the wireless hardware and the phone', () => {
            const enables = () => {
                const ws = createMockWs();
                app.sendDevicesState(ws);
                return Object.fromEntries(
                    ws.messages.map((m) => [m.msgId, payloadOf(ws, m.msgId).enable])
                );
            };
            assert.deepEqual(enables(), {
                AppleCarPlayAvailable: 'On',
                AppleWirelessCarPlayAvailable: 'Off',
                AppleCarPlayConnection: 'Off',
                AppleCarPlaySettings: 'Off',
                AndroidAutoAvailable: 'On',
                AndroidAutoConnection: 'Off',
                AndroidAutoSettings: 'Off'
            });

            withProfile({
                headUnit: { wirelessCarPlay: true },
                signals: { phone: { carPlayConnected: true, androidAutoSettings: true } }
            });
            const wireless = enables();
            assert.equal(wireless.AppleWirelessCarPlayAvailable, 'On');
            assert.equal(wireless.AppleCarPlayConnection, 'On');
            assert.equal(wireless.AndroidAutoSettings, 'On');

            // Only the hub scheme 4 makes CarPlay and Android Auto available, both with one value.
            for (const scheme of [0, 1, 2]) {
                withProfile({
                    headUnit: { usbHubScheme: scheme, carPlayAndroidAuto: undefined }
                });
                const result = enables();
                assert.equal(result.AppleCarPlayAvailable, 'Off', `scheme ${scheme}`);
                assert.equal(result.AndroidAutoAvailable, 'Off', `scheme ${scheme}`);
                assert.equal(result.AppleWirelessCarPlayAvailable, 'Off', `scheme ${scheme}`);
            }
        });

        it('the navigation status follows the navigation card', () => {
            const status = () => {
                const ws = createMockWs();
                app.sendClockState(ws);
                return payloadOf(ws, 'NaviStatus').NaviStatus;
            };
            assert.equal(status(), 'Available');
            withProfile({ headUnit: { navigationCard: false } });
            assert.equal(status(), 'Unavailable');
        });

        it('GPS sync, time zone and daylight saving time are saved, and the set time moves the clock offset', () => {
            app.handleSetGpsSync({ payload: { enableGpsSync: true } });
            assert.equal(current.gpsSync, true);
            app.handleSetTimeZone({ payload: { timeZone: 12 } });
            assert.equal(current.timeZoneIndex, 12);
            app.handleSetDaylightSavingTime({ payload: { enable: true } });
            assert.equal(current.daylightSavingTime, true);

            const nowSeconds = Math.round(Date.now() / 1000);
            app.handleSetTime({ payload: { u32TimestampSec: nowSeconds + 3600 } });
            assert.ok(Math.abs(clockOffset.get() - 3600) < 2);
            assert.equal(current.clockOffsetSeconds, clockOffset.get(), 'it is emulator state');
            assert.equal(fixture.saves, 4, 'and saved');
        });

        it('GPS sync On drops a time set by hand, Off keeps it', () => {
            current.clockOffsetSeconds = 600;
            app.handleSetGpsSync({ payload: { enableGpsSync: 'Off' } });
            assert.equal(clockOffset.get(), 600);
            app.handleSetGpsSync({ payload: { enableGpsSync: 'On' } });
            assert.equal(clockOffset.get(), 0);
        });
    });

    describe('system', () => {
        it('Agreements and Disclaimers opens the AgreementsDisclaimers context (no "And")', () => {
            const ws = createMockWs();
            app.handleSelectAgreementsAndDisclaimers(ws, 'syssettings');
            assert.deepEqual(contexts(ws), ['AgreementsDisclaimers']);
        });

        describe('factory reset', () => {
            it('No closes the confirmation and changes nothing', () => {
                setBackStack(['syssettings', 'SystemTab']);
                current.timeFormat = 'hrs12';
                const ws = createMockWs();

                app.handleSelectFactoryReset(ws, 'syssettings');
                assert.deepEqual(contexts(ws), ['FactoryResetConfirm']);
                assert.equal(dialogs.factoryResetConfirmActive, true);
                app.handleFactoryResetNo(ws);
                assert.equal(dialogs.factoryResetConfirmActive, false);
                assert.deepEqual(backStack(), ['SystemTab']);
                assert.equal(current.timeFormat, 'hrs12');
                assert.equal(fixture.saves, 0);
            });

            it('Yes shows the progress without a counter, blanks the screen, resets the settings and restarts the unit', (t) => {
                const timers = useMockTimers(t);
                setBackStack(['syssettings', 'SystemTab']);
                Object.assign(current, {
                    timeFormat: 'hrs12',
                    distanceUnit: 'Miles',
                    hudHeight: 7,
                    lightingAfs: 'AFS_On',
                    fmFreq: 99.5,
                    cdDisc: 'audioCd',
                    usbSockets: { A: true, B: true }
                });
                current.clockOffsetSeconds = 120;
                settings.currentLanguageId = 'LANGS_DE_GERMAN';
                const state = structuredClone(
                    Object.fromEntries(
                        ['fmFreq', 'cdDisc', 'usbSockets'].map((key) => [key, current[key]])
                    )
                );
                const restarts = [];
                const stop = unitRestart.onRestart((reason) => restarts.push(reason));
                t.after(stop);
                const ws = createMockWs();

                app.handleSelectFactoryReset(ws, 'syssettings');
                app.handleFactoryResetYes(ws);
                assert.equal(dialogs.factoryResetProgressActive, true);
                assert.deepEqual(contexts(ws).at(-1), 'FactoryResetProgress');
                assert.equal(current.timeFormat, 'hrs12', 'nothing is reset yet');

                // Nothing in the firmware sends the n/m counter of SendFactoryResetProgress.
                timers.tick(2000);
                assert.deepEqual(contextPaths(ws).slice(-2), [
                    'syssettings/FactoryResetProgress',
                    'system/IdleStandby'
                ]);
                assert.deepEqual(backStack(), [], 'IdleStandby clears the back stack');
                assert.equal(current.timeFormat, 'hrs12', 'the settings go at the restart');
                assert.deepEqual(restarts, []);

                timers.tick(2000);
                assert.deepEqual(restarts, ['factory reset']);
                assert.equal(dialogs.factoryResetProgressActive, false);
                assert.equal(clockOffset.get(), 0, 'the set time is gone with the reset');
                assert.equal(fixture.saves, 1);
                assert.equal(msgIds(ws).includes('SendFactoryResetProgress'), false);

                for (const key of ['timeFormat', 'distanceUnit', 'hudHeight', 'lightingAfs']) {
                    assert.deepEqual(current[key], settings.DEFAULT_SETTINGS[key], key);
                }
                assert.equal(settings.currentLanguageId, 'LANGS_UK_ENGLISH');
                for (const key of Object.keys(state)) {
                    assert.deepEqual(current[key], state[key], `${key} is emulator state`);
                }
            });

            it('a second Yes during the reset starts nothing new', (t) => {
                const timers = useMockTimers(t);
                const restarts = [];
                const stop = unitRestart.onRestart((reason) => restarts.push(reason));
                t.after(stop);
                const ws = createMockWs();
                app.handleFactoryResetYes(ws);
                app.handleFactoryResetYes(ws);
                timers.tick(2000);
                timers.tick(2000);
                assert.equal(restarts.length, 1);
                assert.equal(fixture.saves, 1);
            });

            it('the reset goes on when the GUI is gone', (t) => {
                const timers = useMockTimers(t);
                const restarts = [];
                const stop = unitRestart.onRestart((reason) => restarts.push(reason));
                t.after(stop);
                const ws = createMockWs();
                app.handleFactoryResetYes(ws);
                ws.readyState = 3;
                const before = ws.messages.length;
                timers.tick(2000);
                timers.tick(2000);
                assert.equal(ws.messages.length, before, 'nothing is sent to a closed socket');
                assert.deepEqual(restarts, ['factory reset']);
            });
        });
    });
});
