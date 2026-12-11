const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const connectedApps = require('./connectedApps');
const mediaInputs = require('./mediaInputs');
const settings = require('./settings');
const { withProfile } = require('../../testing/vehicle');
const { useCleanState } = require('../../testing/state');

function car(destination, model = 'J78A') {
    withProfile({ car: { destination, model } });
}

describe('connectedApps', () => {
    useCleanState();

    describe('visibility, from the destination and the vehicle model', () => {
        // destination, model, then Aha, Pandora, Stitcher (null: the library sends nothing)
        const rows = [
            ['EU', 'J78A', 'Visible', 'Hidden', null],
            ['NA', 'J78A', 'Visible', 'Visible', null],
            ['JP', 'J78A', 'Visible', 'Hidden', null],
            ['4A', 'J78A', 'Visible', 'Hidden', null],
            ['MX', 'J78A', 'Visible', 'Hidden', null],
            ['CT', 'J78A', 'Hidden', 'Hidden', null],
            ['CA', 'J78A', 'Visible', 'Visible', null],
            ['CA', 'J03G', 'Hidden', 'Hidden', 'Hidden'],
            ['NA', 'J03G', 'Visible', 'Visible', null],
            ['EU', 'J03G', 'Visible', 'Hidden', null]
        ];
        for (const [destination, model, aha, pandora, stitcher] of rows) {
            it(`${destination} ${model}: Aha ${aha}, Pandora ${pandora}, Stitcher ${stitcher}`, () => {
                car(destination, model);
                assert.equal(connectedApps.visibility('aharadio'), aha);
                assert.equal(connectedApps.visibility('pandora'), pandora);
                assert.equal(connectedApps.visibility('stitcher'), stitcher);
                assert.equal(connectedApps.visibility('btaudio'), null, 'BT audio sends none');
            });
        }
    });

    describe('what the libraries report', () => {
        it('needs a phone, and the destination must allow the item', () => {
            settings.currentSettings.bluetooth = 'On';
            mediaInputs.setPhoneConnected(true);
            car('NA');
            for (const appName of connectedApps.APPS) {
                assert.equal(connectedApps.libraryAvailable(appName), true, appName);
            }
            car('EU');
            assert.equal(connectedApps.libraryAvailable('pandora'), false);
            assert.equal(connectedApps.libraryAvailable('aharadio'), true);
            car('CA', 'J03G');
            assert.deepEqual(
                connectedApps.APPS.filter(connectedApps.libraryAvailable),
                ['btaudio'],
                'Bluetooth audio has no destination rule'
            );
            mediaInputs.setPhoneConnected(false);
            assert.deepEqual(connectedApps.APPS.filter(connectedApps.libraryAvailable), []);
        });

        it('is nothing for any other application', () => {
            mediaInputs.setPhoneConnected(true);
            assert.equal(connectedApps.libraryAvailable('fmradio'), false);
            assert.equal(connectedApps.libraryAvailable('constructor'), false);
        });
    });

    describe('what a click does (the system table row)', () => {
        function setUp(destination, phone, model) {
            car(destination, model);
            settings.currentSettings.bluetooth = 'On';
            mediaInputs.setPhoneConnected(phone);
        }

        it('activates an available item, opens No Device without audio, else the alert', () => {
            setUp('NA', true);
            assert.equal(connectedApps.selectOutcome('pandora'), 'activate');
            setUp('NA', false);
            assert.equal(connectedApps.selectOutcome('pandora'), 'noDevice');
            setUp('EU', true);
            assert.equal(connectedApps.selectOutcome('pandora'), 'alert');
            assert.equal(connectedApps.selectOutcome('aharadio'), 'activate');
            assert.equal(connectedApps.selectOutcome('btaudio'), 'activate');
            setUp('CA', true, 'J03G');
            assert.equal(connectedApps.selectOutcome('stitcher'), 'alert');
            assert.equal(connectedApps.selectOutcome('btaudio'), 'activate');
        });

        it('has the alert ids of the firmware (UIA_SYSTEM_AlertIdToStr)', () => {
            assert.deepEqual(
                [connectedApps.alertFor('aharadio'), connectedApps.alertFor('pandora')],
                ['System_NoAhaRadio_Alert', 'System_NoPandora_Alert']
            );
            assert.equal(connectedApps.alertFor('stitcher'), 'System_NoStitcher_Alert');
            assert.equal(connectedApps.alertFor('btaudio'), null);
        });
    });
});
