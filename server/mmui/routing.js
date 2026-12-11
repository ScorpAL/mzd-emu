// Events that an application sends but another one answers, by sender and event id. This is data
// only; the dispatcher reads it (dispatcher.js). Every row is one of:
//   { handledBy: 'uiaId' }   the row of that application's table answers it
//   { activate: 'source' }   the event opens an entertainment source (services/audioSourceManager.js)
//   { opensContext: 'Id' }   the event opens context Id of the sender (a cell of the sender's own
//                            decision table; the context exists in the GUI of the sender)
//   { notEmulated: 'why' }   a user action the firmware answers and the emulator does not: the
//                            dispatcher logs it (info) and changes nothing
//   { ignored: 'why' }       a report of the GUI to the native side that changes nothing the GUI
//                            shows: the dispatcher logs it at debug level and changes nothing
// An event that is in no table and no row here is unknown and logged as a warning; it is never
// turned into a context change: the firmware has no rule "SelectXyz opens context Xyz", every
// (event, context) cell is explicit, and the old rule sent the GUI to contexts that do not exist
// (system/RadioFM, netmgmt/Network ...).
//
// Evidence: the event names are the ones in libjciuiasystem.so (strings) and in the GUI of the
// sender (jci/gui/apps/system/js/systemApp.js: the mmuiEvent of the list items, lines 674-794,
// and the dialog buttons). Where a target application is named, it is the item's appName in the
// GUI. The firmware targets of the rows that are not emulated are not decoded.

const NO_APP = 'application not emulated';
const FAVORITES = 'presets are favorites (libjciuiafavorites.so); the favorites are a later phase';
const PHONE_PLAYER =
    'a screen of the player or of the lists, which show what the phone application sends; the emulator has no such application and never reaches it';
const NATIVE_DIALOG = 'dialog opened by the native side only; the emulator never opens it';

const USB_VOICE =
    'a voice (VUI) request: the GUI sends it only after the native side set the user intent (UserIntent Play) or asked for a disambiguation, and the emulator has no voice control';
const USB_WIND = 'winding a USB track (hold of next and previous) is not emulated yet';
const USB_MLT =
    'More Like This needs the Gracenote data (MltPossible is not sent, so the button stays disabled)';

const system = {
    // Entertainment list (GUI systemApp.js:682-699): the firmware activates the source application
    // (libjciuiasystem.so: IsAppAvailable, then ActivateRadioFM/AM, else an alert).
    SelectRadioFM: { activate: 'fmradio' },
    SelectRadioAM: { activate: 'amradio' },
    SelectAuxIn: { activate: 'auxin' },
    SelectAhaRadio: { handledBy: 'aharadio' },
    SelectStitcher: { handledBy: 'stitcher' },
    SelectUSBA: { activate: 'usba' },
    SelectUSBB: { activate: 'usbb' },
    SelectCarPlay: { notEmulated: NO_APP },
    SelectCarPlayWifi: { notEmulated: NO_APP },
    SelectAndroidAuto: { notEmulated: NO_APP },
    SelectDAB: { notEmulated: NO_APP },
    SelectSatRadio: { notEmulated: NO_APP },
    SelectXmAudio: { notEmulated: NO_APP },
    // SelectPandora (like SelectBTAudio) is answered by systemApp.js: the alert and the No Device window are
    // emulated, the application itself is not (EC 83). SelectAhaRadio and SelectStitcher go to their
    // applications, which are partly emulated.
    SelectCD: { activate: 'cd' },
    SelectDVD: { notEmulated: NO_APP },
    SelectTV: { notEmulated: NO_APP },
    SelectTrafficAlert: { notEmulated: NO_APP },
    // Applications list (GUI systemApp.js:744-754)
    SelectXmData: { notEmulated: NO_APP },
    SelectHDTrafficImage: { notEmulated: NO_APP },
    SelectIntelligentDriveMaster: { notEmulated: NO_APP },
    SelectDriverIdentification: { notEmulated: NO_APP },
    SelectEngineOilLevel: { notEmulated: NO_APP },
    SelectVehicleTelemetryTransfer: { notEmulated: NO_APP },
    // Communication list (GUI systemApp.js:786-794) and the notification list items
    SelectActiveCall: { notEmulated: NO_APP },
    SelectNotifications: { notEmulated: NO_APP },
    SelectFavoritesComm: { notEmulated: NO_APP },
    SelectContacts: { notEmulated: NO_APP },
    SelectCallHistory: { notEmulated: NO_APP },
    SelectPhone: { notEmulated: NO_APP },
    SelectSms: { notEmulated: NO_APP },
    SelectEmail: { notEmulated: NO_APP },
    SelectMessageEmail: { notEmulated: NO_APP },
    SelectMessageSMS: { notEmulated: NO_APP },
    SelectMissedCall: { notEmulated: NO_APP },
    SelectSettings: { handledBy: 'common' },
    // Buttons of dialogs and lists that only the native side shows
    SelectNotifyOff: { notEmulated: NATIVE_DIALOG },
    SelectNotifyMessage: { notEmulated: NATIVE_DIALOG },
    SelectRetry: { notEmulated: NATIVE_DIALOG },
    // Reports of the GUI to the native side that change nothing the GUI shows
    NotificationListRetrieveFailure: { ignored: 'the emulator has no notification list' },
    HealthCheckResponse: { ignored: 'the emulator sends no HealthCheckCounter' },
    DisplayOffGUIActivity: { ignored: 'the emulator has no display-off state' },
    DisplayOffNotificationEvent: { ignored: 'the emulator has no display-off state' },
    DisposeIntroVideo: { ignored: 'the emulator plays no intro video' },
    NotifyDisclaimerEnd: { ignored: 'native bookkeeping only' },
    InitializeGuiComplete: { ignored: 'the GUI is up; the emulator has nothing to start' },
    PlayAudioBeep: { ignored: 'the emulator plays no sound' }
};

// Rows for the events that the settings applications send and that HEAD answered with the rule
// "SelectXyz opens context Xyz". The ones that name a context the GUI has are real rows
// (opensContext); the others are user actions whose firmware cell is not decoded.
const NOT_DECODED =
    'the firmware cell of this event is not decoded; the old rule opened a context the GUI does not have';

function notDecoded(...eventIds) {
    return Object.fromEntries(eventIds.map((eventId) => [eventId, { notEmulated: NOT_DECODED }]));
}

function opens(contextId) {
    return { opensContext: contextId };
}

module.exports = {
    system,
    // Common library (the Global.* events that no application answers)
    common: {
        // Common.js:2452: the left button of a template with the legacy "goLeft" style; the firmware row
        // is not decoded and nothing on screen depends on it. The "menuUp" style (Global.MenuUp) is the
        // left button of the USB audio lists, which usbaudioApp.js answers.
        'Global.GoLeft': { ignored: 'left button style goLeft: no row decoded' },
        // Long press on the station, the star of the radio screens (fmradioApp.js:2193, 2740)
        'Global.AddToFavorites': { notEmulated: FAVORITES },
        // The hold of the next and previous buttons of the USB audio screen (usbaudioApp.js:3394-3426)
        'Global.NextHoldStart': { notEmulated: USB_WIND },
        'Global.NextHoldStop': { notEmulated: USB_WIND },
        'Global.PreviousHoldStart': { notEmulated: USB_WIND },
        'Global.PreviousHoldStop': { notEmulated: USB_WIND }
    },
    // FM radio (libjciuiafmradio.so): what the table of fmradioApp.js does not answer. The GUI sends
    // these from screens of other regions or from buttons whose firmware row is a later phase.
    fmradio: {
        SelectFavorites: { notEmulated: FAVORITES },
        SelectFavoritesStation: { notEmulated: FAVORITES },
        NoFavoriteSelected: { notEmulated: FAVORITES },
        SelectAutoMemory: {
            notEmulated:
                'Auto Memory: the firmware has it outside the EU and Japan; the EU screen has the station list'
        },
        SelectGenreSeek: { notEmulated: 'genre seek: the firmware has it for the USA only' },
        SelectUpdateStationList: { notEmulated: 'the Japanese channel list' },
        SelectHDChannels: { notEmulated: 'HD radio: USA only' },
        SelectHDChannel: { notEmulated: 'HD radio: USA only' },
        SelectHDRadioOn: { notEmulated: 'HD radio: USA only' },
        SelectHDRadioOff: { notEmulated: 'HD radio: USA only' },
        SelectiTunesTagging: { notEmulated: 'iTunes tagging: USA only' },
        SelectClose: {
            notEmulated: 'the traffic announcement dialog is opened by the native side only'
        }
    },
    // USB audio (libjciuiausbaudio.so): what the table of usbaudioApp.js does not answer. The first stage
    // has the source, the connection and the Now Playing screen; the lists are the second stage.
    usbaudio: {
        // The lists answer the touch events (usbaudioApp.js); these are what only the voice control sends
        ...Object.fromEntries(
            [
                'BrowseAlbumDisambiguate',
                'ChooseAlbumArtist',
                'DisambiguationArtistAlbumComplete',
                'PlayAlbumDisambiguate',
                'PlayAlbums',
                'PlayAnyAlbum',
                'PlayAnyArtist',
                'PlayArtists',
                'PlayFolder',
                'PlayFolders',
                'PlayGenre',
                'PlayGenres',
                'PlayPlaylist',
                'PlayPlaylists',
                'PlaySongs'
            ].map((eventId) => [eventId, { notEmulated: USB_VOICE }])
        ),
        // Apple devices only (the emulator has UMASS sticks)
        ...Object.fromEntries(
            [
                'BrowseAppleMusicRadios',
                'BrowseAudiobook',
                'BrowseAudiobooks',
                'BrowsePodcast',
                'BrowsePodcasts',
                'PlayAppleMusicRadioIndex',
                'PlayAppleMusicRadios',
                'PlayAudiobooks',
                'PlayChapterIndex',
                'PlayEpisodeIndex',
                'PlayPodcast',
                'PlayPodcasts',
                'SetAudiobookType'
            ].map((eventId) => [
                eventId,
                { notEmulated: 'Apple devices (iPod, iAP) are not emulated; the sticks are UMASS' }
            ])
        ),
        GenerateMoreLikeThis: { notEmulated: USB_MLT },
        // The press and release of the player buttons: the firmware has them for the button feedback
        // (the GUI sends the event itself right after, on release)
        ...Object.fromEntries(
            [
                'PlayPausePress',
                'PlayPauseRelease',
                'RandomPlayPress',
                'RandomPlayRelease',
                'RepeatPress',
                'RepeatRelease',
                'ScanNextTrackPress',
                'ScanNextTrackRelease',
                'ScanPreviousTrackPress',
                'ScanPreviousTrackRelease'
            ].map((eventId) => [
                eventId,
                {
                    ignored:
                        'press or release of a player button: a report of the GUI, the click is the event that acts'
                }
            ])
        )
    },
    // AM radio (libjciuiaamradio.so): what the table of amradioApp.js does not answer. The GUI sends
    // these from screens of other regions or from buttons whose firmware row is a later phase.
    amradio: {
        SelectFavorites: { notEmulated: FAVORITES },
        SelectFavoritesStation: { notEmulated: FAVORITES },
        NoFavoriteSelected: { notEmulated: FAVORITES },
        // Names of the buttons of the UMP bar, which the GUI turns into SelectFavorites and
        // SelectTrafficAlertOn / Off before it sends anything (amradioApp.js:1894, 1900)
        SelectFavoritesAudio: {
            ignored: 'the name of the UMP button; the GUI sends SelectFavorites'
        },
        SelectTafficalert: {
            ignored: 'the name of the UMP button; the GUI sends SelectTrafficAlertOn or Off'
        },
        SelectHD: { notEmulated: 'HD radio: USA only' },
        SelectiTunesTagging: { notEmulated: 'iTunes tagging: USA only' },
        SelectStationList: { notEmulated: 'the firmware has this list for Japan only' },
        SelectStationListJP: { notEmulated: 'the Japanese station list' },
        SelectAreaPresetJP: { notEmulated: 'the Japanese area preset list' },
        SelectChangeStation: {
            notEmulated: 'Japan: the station change of the traffic alert dialog'
        },
        SelectUpdateStationList: { notEmulated: 'the Japanese station list update' },
        UpdateTabList: { notEmulated: 'the Japanese station list tabs' }
    },
    // Shared screens: the Settings and Reset buttons are answered by the common application
    // (commonApp.js, which looks at the sender).
    ecoenergy: {
        SelectReset: { handledBy: 'common' },
        SelectSettings: { handledBy: 'common' },
        SelectApplications: { handledBy: 'system' },
        ...notDecoded('SelectRetry', 'SelectEndingScreen')
    },
    schedmaint: { SelectReset: { handledBy: 'common' }, ...notDecoded('SelectRetry') },
    stitcher: {
        SelectSettings: { handledBy: 'common' },
        SelectStationList: opens('StationList'),
        SelectStation: {
            notEmulated: 'the Stitcher service is gone; the emulator never reaches a station list'
        },
        // The buttons of the player and of the favorites list: the screens come with a show from the phone.
        ...Object.fromEntries(
            [
                'FavoriteThis',
                'RequestMore',
                'SaveFavorites',
                'Skip',
                'ThumbsDown',
                'ThumbsUp',
                'TriggerDisplayReconnecting'
            ].map((eventId) => [eventId, { notEmulated: PHONE_PLAYER }])
        )
    },
    // Aha Radio (libjciuiaaharadio.so): what the table of aharadioApp.js does not answer. Every one of these is
    // sent by a screen that exists only with a station list or a player from the phone (the main list, the
    // episodes, the player, the shout dialogs), which the emulator never reaches (analysis 29, section 5).
    aharadio: {
        // The GUI's own NoDevice context: the native table has no such context and no such event (the No Device
        // window of the system application is the one the car shows).
        SelectSetup: {
            notEmulated: 'a button of the GUI context NoDevice, which the native side never opens'
        },
        ...Object.fromEntries(
            [
                'EndFastForward',
                'EndRewind',
                'GetListChunk',
                'PlayNext',
                'PlayPrevious',
                'SelectCall',
                'SelectDiscard',
                'SelectEpisodes',
                'SelectItem',
                'SelectLBSTab',
                'SelectLocationBasedService',
                'SelectMainList',
                'SelectMap',
                'SelectPresetStation',
                'SelectPresetsTab',
                'SelectSave',
                'SelectSettings',
                'SelectShout',
                'SelectThumbsDown',
                'SelectThumbsUp',
                'StartShout',
                'TriggerDisplayReconnecting'
            ].map((eventId) => [eventId, { notEmulated: PHONE_PLAYER }])
        )
    },
    // "Connect" opens Settings > Devices > Bluetooth, whichever application sends it.
    netmgmt: {
        SelectConnect: { handledBy: 'system' },
        SelectOtherNetwork: opens('OtherNetwork'),
        SelectDisconnect: {
            notEmulated:
                'the firmware runs UIA_NETMGMT_DisconnectNetwork without a context change; the emulator has no network'
        },
        ...notDecoded(
            'SelectDelete',
            'SelectDeleteWiFiNetwork',
            'SelectNameSSID',
            'SelectNetwork',
            'SelectPassword',
            'SelectRememberedNetwork',
            'SelectSecurity',
            'SelectSecurityType',
            'SelectVisibleNetworkConnect'
        )
    },
    // The Settings rows that open other settings applications, and the plain rows of its lists.
    syssettings: {
        SelectVersion: { handledBy: 'sysupdate' },
        SelectMusicDatabaseUpdate: { handledBy: 'sysupdate' },
        SelectBluetooth: { handledBy: 'btpairing' },
        SelectNetworkManagement: { handledBy: 'netmgmt' },
        SelectAbout: opens('About'),
        SelectContactsSortOrder: opens('ContactsSortOrder'),
        SelectPresetMessages: opens('PresetMessages'),
        SelectSetClock: opens('SetClock'),
        SelectKeyboardLanguage: {
            notEmulated: 'the firmware changes the keyboard language; the emulator does not keep it'
        },
        SetCallVolume: {
            notEmulated:
                'firmware: ChangeCallVolume in CommunicationSettings; the emulator has no calls'
        },
        SetDateFormat: { ignored: 'no row in libjciuiasyssettings.so' },
        ResetComSettingsConf: {
            notEmulated:
                'firmware: Communication Settings > Reset (R3); the emulator has no communication settings (EC 90)'
        },
        ...notDecoded('SelectAppleCarPlay', 'SelectPresetMessageFromList')
    },
    vehsettings: {
        SelectSpeedAlarm: opens('SpeedAlarm'),
        SelectRVMBuzzerVolume: opens('RVMVolume')
    },
    btpairing: {
        // Deleting a paired phone (the dialog QesDeleteDevice, analysis 31b section 1.5; the factory reset
        // also loses them): the emulator has one mock phone that stands for a phone in the car and no
        // pairing store, so there is nothing to delete.
        ...Object.fromEntries(
            ['RemoveDevice', 'RemovePairedDevice', 'SelectDevice'].map((eventId) => [
                eventId,
                { notEmulated: 'deleting a paired device: the emulator keeps no pairing store' }
            ])
        ),
        ...notDecoded(
            'SelectAllDevices',
            'SelectAudioOnly',
            'SelectBluetoothInfo',
            'SelectDisconnect',
            'SelectPhoneAndAudio',
            'SelectPhoneOnly',
            'SelectRetry'
        )
    },
    sysupdate: notDecoded('SelectPackage', 'SelectRetry'),
    // The applications behind the Applications list that only have a placeholder screen
    vdt: notDecoded(
        'SelectCDCSetting',
        'SelectClearAllData',
        'SelectClearDriveData',
        'SelectClearLogData',
        'SelectDriveChartDetails',
        'SelectMDDSetting',
        'SelectPhoneDataTransfer',
        'SelectRetry',
        'SelectStartRecording',
        'SelectStopRecording',
        'SelectUSBDataTransfer'
    ),
    warnguide: notDecoded('SelectWarning')
};
