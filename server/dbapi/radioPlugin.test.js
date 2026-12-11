const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const radioPlugin = require('./radioPlugin');
const plugins = require('./plugins');
const { createDbapiHandler } = require('./dbapiServer');
const tuner = require('../mmui/services/tuner');
const settings = require('../mmui/services/settings');
const { assertDbapiReply } = require('../testing/guiContract');
const { createMockWs } = require('../testing/mockWs');
const { useCleanState } = require('../testing/state');

// What the GUI asks for (fmradioApp.js, _fmStationsNeedDataCallback and _addItemsToList).
const list = (changes = {}) =>
    radioPlugin.FmStationList({ genre: 'ALL', region: 'Other', index: 0, limit: 20, ...changes });

// The reply of dbapi_radio_ReturnError for -10000 (21-fm-dbapi-errors.md).
const INVALID = { eCode: -10000, eStr: 'An invalid parameter is passed to the function!' };

describe('the radio DBAPI plugin', () => {
    useCleanState();
    // The tuner starts from the registry defaults, whatever user-settings.json holds.
    beforeEach(() => {
        const { fmFreq, amFreq, radioBand } = settings.DEFAULT_SETTINGS;
        Object.assign(settings.currentSettings, { fmFreq, amFreq, radioBand });
        tuner.reset();
    });

    describe('FmStationList', () => {
        it('the first page: 20 of the 24 stations, by frequency, with the keys the GUI reads', () => {
            const reply = list();
            assertDbapiReply('radio', 'FmStationList', reply);
            assert.equal(reply.eCode, 0);
            assert.equal(reply.totalCount, 24);
            assert.equal(reply.count, 20);
            assert.equal(reply.stationList.length, 20);
            assert.deepEqual(reply.stationList[0], {
                stationName: 'FAKE FM 01',
                frequency: 88.1,
                piCode: 4097,
                genre: 'Pop M'
            });
        });

        it('the second page is the rest, and every station comes once', () => {
            const second = list({ index: 20 });
            assertDbapiReply('radio', 'FmStationList', second);
            assert.equal(second.count, 4);
            assert.equal(second.totalCount, 24);
            const names = [...list().stationList, ...second.stationList].map((s) => s.stationName);
            assert.equal(new Set(names).size, 24);
            assert.deepEqual(
                names,
                tuner.stations().map((s) => s.stationName)
            );
        });

        it('a page in the middle, and a limit of one', () => {
            assert.equal(list({ index: 5, limit: 1 }).stationList[0].stationName, 'FAKE FM 06');
            assert.equal(list({ limit: 0 }).count, 0);
        });

        it('a genre keeps its stations only; ALL keeps all', () => {
            const pop = list({ genre: 'Pop M' });
            assertDbapiReply('radio', 'FmStationList', pop);
            assert.equal(pop.totalCount, 3);
            assert.ok(pop.stationList.every((s) => s.genre === 'Pop M'));
        });

        it('no station of the genre, or an index past the end: the plugin error texts', () => {
            const none = list({ genre: 'Weather' });
            assertDbapiReply('radio', 'FmStationList', none);
            assert.deepEqual(none, {
                eCode: -9998,
                eStr: 'The operation cannot be performed!'
            });
            const past = list({ index: 24 });
            assertDbapiReply('radio', 'FmStationList', past);
            assert.deepEqual(past, INVALID);
            // The plugin tests index >= count, so the index right after the last station fails too.
            assert.deepEqual(list({ index: 23 }).eCode, 0);
            assert.deepEqual(list({ index: 24 }), INVALID);
        });

        it('refuses a request without its mandatory parameters, as the plugin does', () => {
            const cases = [
                [
                    { genre: 'ALL', index: 0, limit: 20 },
                    'No mandatory parameter region in method call.'
                ],
                [
                    { region: 'Other', index: 0, limit: 20 },
                    'No mandatory parameter genre in method call.'
                ],
                [
                    { region: 'Other', genre: 'ALL', limit: 20 },
                    'No mandatory parameter index in method call.'
                ],
                [
                    { region: 'Other', genre: 'ALL', index: 0 },
                    'No mandatory parameter limit in method call.'
                ],
                [{ region: 7, genre: 'ALL', index: 0, limit: 20 }, 'region is not a string value.'],
                [
                    { region: 'Other', genre: 'ALL', index: '0', limit: 20 },
                    'index is not an integer value.'
                ],
                [
                    { region: 'Other', genre: 'ALL', index: -1, limit: 20 },
                    'index is a negative integer.'
                ],
                [
                    { region: 'Other', genre: 'ALL', index: 0, limit: -5 },
                    'limit is a negative integer.'
                ],
                [undefined, 'No mandatory parameter region in method call.']
            ];
            for (const [params, eStr] of cases) {
                const reply = radioPlugin.FmStationList(params);
                assertDbapiReply('radio', 'FmStationList', reply);
                assert.deepEqual(reply, INVALID, eStr);
            }
        });
    });

    describe('FmNowPlayingMetadata', () => {
        it('the radio text and genre of the station that is received', () => {
            tuner.tuneTo(96.1);
            const reply = radioPlugin.FmNowPlayingMetadata({ region: 'Other' });
            assertDbapiReply('radio', 'FmNowPlayingMetadata', reply);
            assert.deepEqual(reply, {
                eCode: 0,
                eStr: '',
                trackTitle: '',
                albumName: '',
                artistName: '',
                genre: 'News',
                radioText: 'FAKE radio text of FAKE FM 11',
                sisData: '',
                albumArtPath: '',
                stationLogoPath: ''
            });
        });

        it('on a frequency with no station, everything is empty', () => {
            const reply = radioPlugin.FmNowPlayingMetadata({ region: 'Other' });
            assertDbapiReply('radio', 'FmNowPlayingMetadata', reply);
            assert.equal(reply.radioText, '');
            assert.equal(reply.genre, '');
        });

        it('needs the region', () => {
            const reply = radioPlugin.FmNowPlayingMetadata({});
            assertDbapiReply('radio', 'FmNowPlayingMetadata', reply);
            assert.deepEqual(reply, INVALID);
        });
    });

    it('is answered through the DBAPI frames with the ids of the request', () => {
        tuner.tuneTo(88.1);
        const handle = createDbapiHandler(plugins);
        const ws = createMockWs();
        handle(ws, {
            msgType: 'method',
            msgContent: {
                api: 'radio',
                methodName: 'FmStationList',
                reqId: 41,
                params: { genre: 'ALL', region: 'Other', index: 20, limit: 20 }
            }
        });
        handle(ws, {
            msgType: 'method',
            msgContent: {
                api: 'radio',
                methodName: 'FmNowPlayingMetadata',
                reqId: 42,
                params: { region: 'Other' }
            }
        });
        assert.deepEqual(
            ws.messages.map((m) => [
                m.msgType,
                m.msgContent.api,
                m.msgContent.methodName,
                m.msgContent.reqId
            ]),
            [
                ['methodResponse', 'radio', 'FmStationList', 41],
                ['methodResponse', 'radio', 'FmNowPlayingMetadata', 42]
            ]
        );
        assert.equal(ws.messages[0].msgContent.params.count, 4);
        assert.equal(ws.messages[1].msgContent.params.radioText, 'FAKE radio text of FAKE FM 01');
    });

    describe('AmAutoMemoryList and AmNowPlayingMetadata', () => {
        it('no stations: the error -9998 of the plugin, with its text', () => {
            const reply = radioPlugin.AmAutoMemoryList({});
            assertDbapiReply('radio', 'AmAutoMemoryList', reply);
            assert.deepEqual(reply, { eCode: -9998, eStr: 'The operation cannot be performed!' });
        });

        it('after an update: every station of the band by frequency, with no name and no PI code', () => {
            settings.currentSettings.amAutoMemory = [549, 1089];
            tuner.reset();
            const reply = radioPlugin.AmAutoMemoryList({});
            assertDbapiReply('radio', 'AmAutoMemoryList', reply);
            assert.equal(reply.eCode, 0);
            assert.equal(reply.totalCount, 2);
            assert.deepEqual(reply.autoMemoryList, [
                { frequency: 549, stationName: '', piCode: 0, relayName: '' },
                { frequency: 1089, stationName: '', piCode: 0, relayName: '' }
            ]);
        });

        it('the metadata of the European AM band is empty', () => {
            const reply = radioPlugin.AmNowPlayingMetadata({ region: 'Other' });
            assertDbapiReply('radio', 'AmNowPlayingMetadata', reply);
            assert.equal(reply.eCode, 0);
            assert.deepEqual(radioPlugin.AmNowPlayingMetadata({}), INVALID);
        });
    });
});
