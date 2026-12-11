const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const services = require('./services');
const { createAppsdkHandler } = require('./appsdkServer');
const { createMockWs } = require('../testing/mockWs');
const { useCleanState } = require('../testing/state');
const usbPorts = require('../mmui/services/usbPorts');

const handle = createAppsdkHandler(services);

// The reply `params` of a request, or the whole frame when it is an error.
function ask(serviceName, methodName, params) {
    const ws = createMockWs();
    handle(ws, { msgType: 'method', serviceName, methodName, reqId: 1, params });
    return ws.messages[0];
}

describe('the APPSDK services', () => {
    it('answer exactly the services and methods the emulated GUI applications call', () => {
        assert.deepEqual(
            Object.fromEntries(Object.entries(services).map(([name, s]) => [name, Object.keys(s)])),
            {
                cd: ['GetFolderContents_Req'],
                msg: ['Connect', 'Disconnect', 'GetNewMessagesList', 'GetPresetMessageList'],
                fav: ['GetFavoriteList'],
                navifav: ['GetFavoriteList', 'GetFavoritesCount'],
                usbms: ['BrowseContext', 'GetAlphabet', 'GetBrowseFolderInfo']
            }
        );
    });

    // Request, and the keys the GUI reads from the reply (jci/gui/apps, cited in services.js).
    const replies = [
        ['msg', 'Connect', {}, { status: 100, connection: 1 }],
        ['msg', 'Disconnect', {}, {}],
        ['msg', 'GetNewMessagesList', {}, { status: 107 }],
        [
            'msg',
            'GetPresetMessageList',
            {},
            { list: { presetMessagesCount: 0, presetMessages: [] } }
        ],
        [
            'fav',
            'GetFavoriteList',
            { category: 1 },
            { return_category: 1, favList: { arr_fav: [] } }
        ],
        ['navifav', 'GetFavoriteList', {}, { FavoriteList: { favoriteList: [], count: 0 } }],
        ['navifav', 'GetFavoritesCount', undefined, { count: 0 }]
    ];
    for (const [serviceName, methodName, params, expected] of replies) {
        it(`${serviceName}.${methodName} is answered with nothing in it`, () => {
            assert.deepEqual(ask(serviceName, methodName, params), {
                msgType: 'methodResponse',
                serviceName,
                methodName,
                reqId: 1,
                params: expected
            });
        });
    }

    describe('cd.GetFolderContents_Req', () => {
        const discDrive = require('../mmui/services/discDrive');
        const settings = require('../mmui/services/settings');
        useCleanState();

        it('is an error without a disc (the GUI logs it and shows an empty list)', () => {
            settings.currentSettings.cdDisc = 'none';
            discDrive.reset();
            assert.equal(
                ask('cd', 'GetFolderContents_Req', { index: 0, itemsCount: 30 }).msgType,
                'methodErrorResponse'
            );
        });

        it('lists a data disc by the folder that is shown: folders (70) first, then files (84)', () => {
            settings.currentSettings.cdDisc = 'dataCd';
            discDrive.reset();
            discDrive.browseRoot();
            let reply = ask('cd', 'GetFolderContents_Req', { index: 0, itemsCount: 30 }).params;
            assert.equal(reply.totalItemsInFolder, 4);
            assert.deepEqual(
                reply.itemList.item_List.map((i) => [i.item_Index, i.item_Type, i.item_Name]),
                [
                    [0, 70, 'Rock'],
                    [1, 70, 'Jazz'],
                    [2, 84, 'fake-unicode.mp3'],
                    [3, 84, 'no tags.mp3']
                ]
            );
            discDrive.browseInto(1);
            reply = ask('cd', 'GetFolderContents_Req', { index: 0, itemsCount: 1 }).params;
            assert.equal(reply.listSize, 1);
            assert.equal(reply.totalItemsInFolder, 2);
        });

        it('lists the tracks of the disc in chunks, counted from 0, with names that are not empty', () => {
            settings.currentSettings.cdDisc = 'audioCd';
            discDrive.reset();
            const all = ask('cd', 'GetFolderContents_Req', { index: 0, itemsCount: 30 }).params;
            assert.equal(all.totalItemsInFolder, 8);
            assert.equal(all.listSize, 8);
            assert.deepEqual(all.itemList.item_List[0], {
                item_Index: 0,
                item_Type: 84,
                item_Name: 'Track 1'
            });
            const chunk = ask('cd', 'GetFolderContents_Req', { index: 6, itemsCount: 30 }).params;
            assert.deepEqual(
                chunk.itemList.item_List.map((item) => item.item_Index),
                [6, 7]
            );
            assert.equal(chunk.listSize, 2);
            assert.equal(chunk.totalItemsInFolder, 8);
        });
    });

    it('the msg connection handle is not 0, which the GUI reads as "no connection"', () => {
        assert.ok(ask('msg', 'Connect', {}).params.connection);
    });

    it('the services of applications that are not emulated get the error frame', () => {
        for (const [serviceName, methodName] of [
            ['sxms', 'GetChannelList'],
            ['msg', 'GetMessageList'],
            ['fav', 'GetFavoriteContactDetail']
        ]) {
            assert.equal(ask(serviceName, methodName, {}).msgType, 'methodErrorResponse');
        }
    });

    describe('usbms', () => {
        useCleanState();
        const invalid = 2147483647;
        const filter = (filterEnum, idLevel1 = invalid, sortOrder = 1) => ({
            filterEnum,
            idLevel1,
            idLevel2: invalid,
            idLevel3: invalid,
            sortOrder
        });
        const browse = (deviceId, f, offset = 0, count = 20) =>
            ask('usbms', 'BrowseContext', {
                browseContext: {
                    deviceId,
                    filterList: { filter: [f] },
                    playListName: '',
                    offset,
                    count
                },
                browseContext_sz: { filterList_sz: { filter_sz: 1 } }
            });

        it('BrowseContext lists the stick that the deviceId names, a page at a time', () => {
            usbPorts.reset();
            usbPorts.setPlugged('A', true);
            usbPorts.setPlugged('B', true);
            const first = browse(1, filter(6));
            assert.equal(first.msgType, 'methodResponse');
            assert.equal(first.params.browseContextReply.totalCount, 62);
            assert.equal(first.params.browseContextReply.itemList.length, 20);
            assert.equal(first.params.browseContextReply.result, 0);
            const next = browse(1, filter(6), 20, 30);
            assert.equal(next.params.browseContextReply.itemList.length, 30);
            assert.notDeepEqual(
                next.params.browseContextReply.itemList[0],
                first.params.browseContextReply.itemList[0]
            );
            assert.equal(browse(2, filter(6)).params.browseContextReply.totalCount, 4);
        });

        it('GetAlphabet answers the letters of the list with the index of the first name', () => {
            usbPorts.reset();
            usbPorts.setPlugged('A', true);
            const reply = ask('usbms', 'GetAlphabet', {
                getAlphabet: { deviceId: 1, filterList: { filter: [filter(6)] } },
                getAlphabet_sz: { filterList_sz: { filter_sz: 1 } }
            });
            const letters = reply.params.getAlphabetReply.item;
            assert.deepEqual(letters[0], { letter: '#', index: -1 });
            assert.ok(letters.some((entry) => entry.index > 0));
        });

        it('GetBrowseFolderInfo answers the parent and the name of a folder', () => {
            usbPorts.reset();
            usbPorts.setPlugged('A', true);
            const request = (itemId) =>
                ask('usbms', 'GetBrowseFolderInfo', {
                    getBrowseFolderInfo: {
                        deviceId: 1,
                        filterList: { filter: [filter(4, itemId, 1)] },
                        itemId
                    },
                    getBrowseFolderInfo_sz: { filterList_sz: { filter_sz: 1 } }
                });
            assert.deepEqual(request(1).params, {
                getBrowseFolderInfoReply: { result: 0, parentId: 0, parentName: '', folderName: '' }
            });
            assert.equal(request(2).params.getBrowseFolderInfoReply.folderName, 'Rock');
            assert.equal(request(2).params.getBrowseFolderInfoReply.parentId, 1);
            assert.equal(request(9999).msgType, 'methodErrorResponse');
        });

        it('answers an error for a device that is not plugged in, and for a filter it does not know', () => {
            usbPorts.reset();
            usbPorts.setPlugged('A', true);
            assert.equal(browse(2, filter(6)).msgType, 'methodErrorResponse', 'B is empty');
            assert.equal(browse(7, filter(6)).msgType, 'methodErrorResponse');
            assert.equal(browse(1, filter(99)).msgType, 'methodErrorResponse');
        });
    });
});
