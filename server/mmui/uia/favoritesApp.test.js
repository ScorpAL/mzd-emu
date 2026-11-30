const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const fmradioApp = require('./fmradioApp');
const systemApp = require('./systemApp');
const dispatcher = require('../dispatcher');
const mockAppsdk = require('../../services/mockAppsdk');
const { createMockWs, contextPaths, msgIds } = require('../../testing/mockWs');
const { useCleanState, backStack } = require('../../testing/state');

describe('favoritesApp', () => {
    useCleanState();

    beforeEach(() => {
        mockAppsdk.resetFavorites();
    });

    it('SelectFavorites from FM radio sends status messages and opens FavoritesRadioTab', () => {
        const ws = createMockWs();
        dispatcher(ws, 'fmradio', 'SelectFavorites', {});

        assert.deepEqual(contextPaths(ws), ['favorites/FavoritesRadioTab']);
        const ids = msgIds(ws);
        assert.ok(ids.includes('PhoneStatus'));
        assert.ok(ids.includes('NaviSdCardStatus'));
        assert.ok(ids.includes('AudioStatusRadioPlay'));
    });

    it('SelectFavoritesComm from Communication opens FavoritesCommTab', () => {
        const ws = createMockWs();
        dispatcher(ws, 'system', 'SelectFavoritesComm', {});

        assert.deepEqual(contextPaths(ws), ['favorites/FavoritesCommTab']);
        const ids = msgIds(ws);
        assert.ok(ids.includes('PhoneStatus'));
        assert.ok(ids.includes('NaviSdCardStatus'));
    });

    it('systemApp enables favorites in Communication and Applications state', () => {
        const ws = createMockWs();
        systemApp.handleSelectCommunication(ws);

        const statusMenus = ws.messages.filter(
            (m) => m.msgId === 'StatusMenu' && m.params.payload.statusMenu.appName === 'favorites'
        );
        assert.equal(statusMenus.length, 1);
        assert.equal(statusMenus[0].params.payload.statusMenu.appStatus, 'Available');
    });

    it('SelectFavoritesTab replaces current tab on the back stack', () => {
        const ws = createMockWs();
        dispatcher(ws, 'fmradio', 'SelectFavorites', {});
        assert.equal(backStack().length, 1);

        dispatcher(ws, 'favorites', 'SelectFavoritesTab', {
            payload: { favoritesTab: 'Communication' }
        });

        assert.equal(backStack().length, 1);
        assert.equal(backStack()[0].ctxtId, 'FavoritesCommTab');
        assert.deepEqual(contextPaths(ws), [
            'favorites/FavoritesRadioTab',
            'favorites/FavoritesCommTab'
        ]);
    });

    it('SelectFavoriteList on Radio tunes fmradioApp and returns to NowPlaying', () => {
        const ws = createMockWs();
        fmradioApp.setState({ currentFreq: 95.3, currentStationName: 'Rock Classics' });

        dispatcher(ws, 'favorites', 'SelectFavoriteList', {
            payload: { favoritesTab: 'Radio', favId: 1, position: 0, selection: 'RadioFM' }
        });

        assert.equal(fmradioApp.getState().currentFreq, 88.5);
        assert.equal(fmradioApp.getState().currentStationName, 'Jazz 24/7');
        assert.deepEqual(contextPaths(ws), ['fmradio/NowPlaying']);
    });

    it('SelectFavoriteList on Communication opens FavoritesContactDetails', () => {
        const ws = createMockWs();
        dispatcher(ws, 'favorites', 'SelectFavoriteList', {
            payload: {
                favoritesTab: 'Communication',
                favId: 101,
                position: 0,
                selection: 'CommContact'
            }
        });

        assert.deepEqual(contextPaths(ws), ['favorites/FavoritesContactDetails']);
        const ctxtChg = ws.messages.find((m) => m.msgType === 'ctxtChg');
        assert.equal(ctxtChg.params.payload.favoriteId, 101);
    });

    it('SelectAddRadioCurrent adds the current station and sends ResultFavoriteAdd', () => {
        const ws = createMockWs();
        fmradioApp.setState({ currentFreq: 103.0, currentStationName: 'Public Radio' });

        dispatcher(ws, 'fmradio', 'SelectFavorites', {});
        dispatcher(ws, 'favorites', 'SelectAddEditFavorite', {});
        dispatcher(ws, 'favorites', 'SelectAddRadioCurrent', {});

        const addMsg = ws.messages.find((m) => m.msgId === 'ResultFavoriteAdd');
        assert.ok(addMsg);
        assert.equal(addMsg.params.payload.resultInfo.result, 'Success');
        assert.equal(addMsg.params.payload.resultInfo.favoritesTab, 'Radio');
        assert.equal(mockAppsdk.getRadioFavorites().length, 4);
    });
});
