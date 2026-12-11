const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const services = require('./services');
const { createAppsdkHandler } = require('./appsdkServer');
const { createMockWs } = require('../testing/mockWs');
const { useCleanState } = require('../testing/state');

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
                usbms: ['BrowseContext', 'GetAlphabet']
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
        ['navifav', 'GetFavoritesCount', undefined, { count: 0 }],
        ['usbms', 'BrowseContext', {}, { browseContextReply: { totalCount: 0, itemList: [] } }],
        ['usbms', 'GetAlphabet', {}, { getAlphabetReply: { item: [] } }]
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
});
