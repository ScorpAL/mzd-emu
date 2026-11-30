const protocol = require('../protocol');
const sendContextChange = protocol.sendContextChange;
const navigationState = require('../state/navigationState');
const settings = require('../services/settings');
const mockAppsdk = require('../../services/mockAppsdk');
const fmradioApp = require('./fmradioApp');
const logger = require('../../logger');

let activeTab = 'Radio';

function sendFavoritesMsg(ws, msgId, payload) {
    const msg = JSON.stringify({
        msgType: 'msg',
        uiaId: 'favorites',
        msgId: msgId,
        params: { payload: payload }
    });
    ws.send(msg);
    logger.debug('favorites', 'Sent message msgId=%s', msgId);
}

function sendFavoritesState(ws) {
    const phoneConnected = settings.HARDWARE_CONFIG.phoneBluetoothConnection === 'On';
    const naviAvailable = settings.HARDWARE_CONFIG.navigationSdCard === 'On';
    const radioState = fmradioApp.getState();

    sendFavoritesMsg(ws, 'PhoneStatus', {
        phoneStatus: phoneConnected ? 'Connected' : 'Disconnected',
        phoneDeviceID: phoneConnected ? 1 : -1
    });
    sendFavoritesMsg(ws, 'NaviSdCardStatus', {
        naviSdStatus: naviAvailable ? 'Available' : 'Unavailable'
    });
    sendFavoritesMsg(ws, 'AudioStatusRadioPlay', {
        radioPlay: 'FM',
        stationName: radioState.currentStationName || '',
        freq: radioState.currentFreq
    });
}

function getTabContextId(tab) {
    if (tab === 'Communication') {
        return 'FavoritesCommTab';
    }
    if (tab === 'Navigation') {
        return 'FavoritesNaviTab';
    }
    return 'FavoritesRadioTab';
}

function handleSelectFavorites(ws) {
    activeTab = 'Radio';
    sendFavoritesState(ws);
    sendContextChange(ws, 'favorites', 'FavoritesRadioTab');
}

function handleSelectFavoritesComm(ws) {
    activeTab = 'Communication';
    sendFavoritesState(ws);
    sendContextChange(ws, 'favorites', 'FavoritesCommTab');
}

function handleSelectFavoritesTab(ws, params) {
    const tab =
        params && params.payload && params.payload.favoritesTab
            ? params.payload.favoritesTab
            : 'Radio';
    activeTab = tab;
    // Tabs are siblings, so replace the current stack entry instead of adding depth.
    if (navigationState.goBackStack.length > 0) {
        navigationState.goBackStack.pop();
    }
    sendFavoritesState(ws);
    sendContextChange(ws, 'favorites', getTabContextId(tab));
}

function handleSelectFavoriteList(ws, params) {
    const payload = params && params.payload ? params.payload : {};
    const tab = payload.favoritesTab || activeTab;
    const favId = payload.favId;

    if (tab === 'Radio') {
        const fav = mockAppsdk.getRadioFavorites().find((f) => f.id === favId);
        if (fav) {
            const freq = parseFloat(fav.frequency);
            fmradioApp.setState({
                currentFreq: Number.isNaN(freq) ? fmradioApp.getState().currentFreq : freq,
                currentStationName: fav.stationName || ''
            });
            fmradioApp.sendRadioTunerStatus(ws);
            sendFavoritesMsg(ws, 'ActiveFavId', { favId: fav.id, playStatus: true });
        }
        sendContextChange(ws, 'fmradio', 'NowPlaying');
        return;
    }

    if (tab === 'Communication') {
        if (payload.selection === 'CommPhone') {
            const fav = mockAppsdk.getCommFavorites().find((f) => f.id === favId);
            const phoneApp = require('./phoneApp');
            phoneApp.triggerSimulatedCall(ws, fav ? fav.name : '', fav ? fav.number : '');
            return;
        }
        sendContextChange(ws, 'favorites', 'FavoritesContactDetails', {
            payload: { favoriteId: favId }
        });
    }
}

function handleSelectFavoriteListLong(ws, params) {
    const payload = params && params.payload ? params.payload : {};
    const tab = payload.favoritesTab || activeTab;
    if (tab === 'Communication') {
        sendContextChange(ws, 'favorites', 'EditFavoritesComm', { payload: payload });
    } else if (tab === 'Navigation') {
        sendContextChange(ws, 'favorites', 'EditFavoritesNavi', { payload: payload });
    } else {
        sendContextChange(ws, 'favorites', 'EditFavoritesRadio', { payload: payload });
    }
}

function handleSelectDetailsNumber(ws, params) {
    const payload = params && params.payload ? params.payload : {};
    const phoneApp = require('./phoneApp');
    phoneApp.triggerSimulatedCall(ws, payload.displayName || '', payload.phoneNumber || '');
}

function handleSelectAddEditFavorite(ws) {
    if (activeTab === 'Communication') {
        sendContextChange(ws, 'favorites', 'AddEditFavoritesComm');
    } else if (activeTab === 'Navigation') {
        sendContextChange(ws, 'favorites', 'AddEditFavoritesNavi');
    } else {
        sendContextChange(ws, 'favorites', 'AddEditFavoritesRadio');
    }
}

function handleAddCurrentRadioFavorite(ws) {
    const radioState = fmradioApp.getState();
    const fav = mockAppsdk.addRadioFavorite(radioState.currentStationName, radioState.currentFreq);
    sendFavoritesMsg(ws, 'ResultFavoriteAdd', {
        resultInfo: {
            result: 'Success',
            favoritesTab: 'Radio',
            favId: fav.id,
            displayName: fav.name,
            radioType: 'FM'
        }
    });
}

function handleSelectAddRadioCurrent(ws) {
    handleAddCurrentRadioFavorite(ws);
    const stack = navigationState.goBackStack;
    if (
        stack.length > 0 &&
        stack[stack.length - 1].uiaId === 'favorites' &&
        stack[stack.length - 1].ctxtId === 'AddEditFavoritesRadio'
    ) {
        stack.pop();
    }
    sendContextChange(ws, 'favorites', 'FavoritesRadioTab', undefined, undefined, true);
}

function handleSelectDelete(ws) {
    sendContextChange(ws, 'favorites', 'SelectFavoriteToDelete', {
        payload: { favoritesTab: activeTab }
    });
}

function handleSelectMove(ws) {
    sendContextChange(ws, 'favorites', 'SelectFavoriteToMove', {
        payload: { favoritesTab: activeTab }
    });
}

function handleSelectRename(ws) {
    sendContextChange(ws, 'favorites', 'SelectFavoriteToRename', {
        payload: { favoritesTab: activeTab }
    });
}

const events = {
    SelectFavorites: (ws) => handleSelectFavorites(ws),
    SelectFavoritesComm: (ws) => handleSelectFavoritesComm(ws),
    SelectFavoritesTab: (ws, params) => handleSelectFavoritesTab(ws, params),
    SelectFavoriteList: (ws, params) => handleSelectFavoriteList(ws, params),
    SelectFavoriteListLong: (ws, params) => handleSelectFavoriteListLong(ws, params),
    SelectDetailsNumber: (ws, params) => handleSelectDetailsNumber(ws, params),
    SelectAddEditFavorite: (ws) => handleSelectAddEditFavorite(ws),
    SelectAddRadioCurrent: (ws) => handleSelectAddRadioCurrent(ws),
    'Global.AddToFavorites': (ws) => handleAddCurrentRadioFavorite(ws),
    SelectDelete: (ws) => handleSelectDelete(ws),
    SelectMove: (ws) => handleSelectMove(ws),
    SelectRename: (ws) => handleSelectRename(ws)
};

module.exports = {
    events,
    sendFavoritesMsg,
    sendFavoritesState,
    handleSelectFavorites,
    handleSelectFavoritesComm,
    handleSelectFavoritesTab,
    handleSelectFavoriteList,
    handleSelectFavoriteListLong,
    handleSelectDetailsNumber,
    handleSelectAddEditFavorite,
    handleSelectAddRadioCurrent,
    handleAddCurrentRadioFavorite,
    handleSelectDelete,
    handleSelectMove,
    handleSelectRename
};
