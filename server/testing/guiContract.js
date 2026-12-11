const assert = require('node:assert/strict');

// What the GUI of an application reads, written by hand from the GUI JS (jci/gui/apps), so that a test can
// check the messages the server sends against it without reading jci/ at run time. A message the
// server sends with a key the GUI does not read, without a key it does read, with an id the GUI has no
// handler for, or a context change to a context the GUI does not have, is a bug in the server.
// guiContract.jci.test.js compares this table with jci/gui when that tree is present.
//
// `events` are the events the GUI of the application sends to the server (not the Global.* ones, which
// every application shares): the server must answer each of them (a table row, or a row in routing.js).
// guiContract.jci.test.js recomputes the list from the GUI source and fails when the two differ.
//
// A message row may also carry `enums` ({ path: [allowed strings] }: the values the server may send there) and
// `alias` ({ prefix: 'variable' }: the handler copies payload.<prefix> into this._<variable> and reads the keys
// from there; prefix '' is the whole payload). Both are checked against the GUI by guiContract.jci.test.js.
//
// Only the applications listed in CONTRACT.apps are checked; messages of any other application pass
// unchecked. An application is added by writing its rows from its GUI file.

// One message: `reads` are the payload paths (a.b = key b of object a) that the handler reads, and
// `file:line` is the entry of the GUI's _messageTable, relative to jci/gui/apps. `optional` are paths that the
// handler reads when they are there (hasOwnProperty) and that a message may leave out.
function message(file, line, reads, extra = {}) {
    return { cite: `${file}:${line}`, reads, ...extra };
}

// The common case of vehsettings: the handler reads payload.evData only.
function ev(line) {
    return message('vehsettings/js/vehsettingsApp.js', line, ['evData']);
}

// The replies of the DBAPI (port 2766) are read from msg.msgContent.params by the callback that the GUI gave
// with the request. Per method: `cite` is the callback (file:line of its definition), `reads` the keys it reads,
// `items` the keys of each element of a list (path: [keys]), and `native` the keys the real plugin adds that the
// GUI does not read (libdbapiradio.so). A reply with an error (eCode other than 0) has eCode and eStr only.
const CONTRACT = {
    dbapi: {
        'radio.FmStationList': {
            cite: 'fmradio/js/fmradioApp.js:4546',
            reads: ['eCode', 'totalCount', 'count', 'stationList'],
            items: { stationList: ['stationName', 'frequency', 'piCode', 'genre'] },
            native: ['eStr']
        },
        // The GUI keeps the whole reply as this._cachedAutoMemoryList (the callback at 3026) and reads it
        // in the function that fills the list; relayName is read for Japan only.
        'radio.AmAutoMemoryList': {
            cite: 'amradio/js/amradioApp.js:2309',
            prefix: '_cachedAutoMemoryList',
            reads: ['eCode', 'totalCount', 'autoMemoryList'],
            items: { autoMemoryList: ['frequency', 'piCode', 'stationName', 'relayName'] },
            native: ['eStr']
        },
        // albumArtPath is read by the callback of the second request (line 3095).
        'radio.AmNowPlayingMetadata': {
            cite: 'amradio/js/amradioApp.js:3052',
            reads: ['eCode', 'trackTitle', 'albumName', 'artistName', 'sisData'],
            items: {},
            native: ['eStr', 'albumArtPath']
        },
        'radio.FmNowPlayingMetadata': {
            cite: 'fmradio/js/fmradioApp.js:4812',
            reads: [
                'eCode',
                'trackTitle',
                'albumName',
                'artistName',
                'genre',
                'radioText',
                'sisData',
                'albumArtPath',
                'stationLogoPath'
            ],
            items: {},
            native: ['eStr']
        }
    },
    apps: {
        // GUI _messageTable of systemApp.js (from line 520) and _contextTable (line 89)
        system: {
            events: [
                'DisplayOffGUIActivity',
                'DisposeIntroVideo',
                'HealthCheckResponse',
                'NotificationListRetrieveFailure',
                'NotifyDisclaimerEnd',
                'SelectActiveCall',
                'SelectAhaRadio',
                'SelectAndroidAuto',
                'SelectApplications',
                'SelectAuxIn',
                'SelectBTAudio',
                'SelectCD',
                'SelectCallHistory',
                'SelectCarPlay',
                'SelectCarPlayWifi',
                'SelectCommunication',
                'SelectConnect',
                'SelectContacts',
                'SelectDAB',
                'SelectDVD',
                'SelectDriveRecord',
                'SelectDriverIdentification',
                'SelectEcoEnergy',
                'SelectEmail',
                'SelectEngineOilLevel',
                'SelectEntertainment',
                'SelectEntertainmentMenu',
                'SelectFavoritesComm',
                'SelectHDTrafficImage',
                'SelectIntelligentDriveMaster',
                'SelectNavigation',
                'SelectNotifications',
                'SelectNotifyMessage',
                'SelectNotifyOff',
                'SelectPandora',
                'SelectPhone',
                'SelectRadioAM',
                'SelectRadioFM',
                'SelectRetry',
                'SelectSatRadio',
                'SelectSchedMaint',
                'SelectSettings',
                'SelectSms',
                'SelectStitcher',
                'SelectTV',
                'SelectTrafficAlert',
                'SelectUSBA',
                'SelectUSBB',
                'SelectVehicleStatusMonitor',
                'SelectVehicleTelemetryTransfer',
                'SelectWarnGuide',
                'SelectXmAudio',
                'SelectXmData',
                'Timeout'
            ],
            messages: {
                StatusMenu: message('system/js/systemApp.js', 532, [
                    'statusMenu.appName',
                    'statusMenu.appStatus'
                ]),
                StatusMenuBTAudio: message('system/js/systemApp.js', 541, [
                    'appStatus',
                    'deviceName'
                ]),
                // The handler copies payload.statusMenuUSBAudio into `status` and reads the keys from it.
                StatusMenuUSBAudio: message(
                    'system/js/systemApp.js',
                    538,
                    [
                        'statusMenuUSBAudio.usbAB',
                        'statusMenuUSBAudio.statusMenu.appStatus',
                        'statusMenuUSBAudio.displayName'
                    ],
                    { alias: { statusMenuUSBAudio: 'status' } }
                ),
                StatusMenuVisible: message('system/js/systemApp.js', 535, ['appName', 'state']),
                StatusUpdateAudioSource: message('system/js/systemApp.js', 556, [
                    'statusAudio.audioSource',
                    'statusAudio.audioActive'
                ]),
                StatusUpdateEcoEnergy: message('system/js/systemApp.js', 544, ['fuelType']),
                StatusUpdateSchedMaint: message('system/js/systemApp.js', 565, ['due']),
                TimedSBN_SourceNotAvailable: message('system/js/systemApp.js', 553, [
                    'audioSource'
                ]),
                WarningStatusCount: message('system/js/systemApp.js', 562, ['warningcount'])
            },
            contexts: [
                'HomeScreen',
                'Communication',
                'Entertainment',
                'Applications',
                'VehicleStatusMonitor',
                'NoConnectionNotify',
                'NotifyDialog',
                'NotificationList',
                'NotificationListRetry',
                'NoDevice',
                'NoDeviceWCP',
                'DisplayOff',
                'Disclaimer',
                'SystemWarning',
                'SourceReconnect',
                'SourceReconnectFailed',
                'IntroAnimation',
                'QuickStartLoop',
                'PowerDownAnimation',
                'IdleStandby',
                'WaitForEnding',
                'EnableRVR',
                'RVRInstructions',
                'SiriInSession',
                'SiriLaunchingError'
            ]
        },
        // GUI _messageTable of vehsettingsApp.js (line 3227) and _contextTable (line 1385)
        vehsettings: {
            events: [
                'GoAutoHeadlightOn',
                'GoCHLT',
                'GoCamera360View',
                'GoDRSSReset',
                'GoDoorLock',
                'GoDoorLockMode',
                'GoDoorLockReset',
                'GoDoorRelockTime',
                'GoFOW',
                'GoHUDReset',
                'GoKeylessLockBeepVol',
                'GoLAS',
                'GoLASReset',
                'GoLASSound',
                'GoLASTiming',
                'GoLDWSReset',
                'GoLDWSTiming',
                'GoLighting',
                'GoLightingReset',
                'GoMRCC',
                'GoSBS',
                'GoSBSReset',
                'GoSBS_SCBS',
                'GoSBS_SCBSReset',
                'GoSBS_SCBS_J36IPM',
                'GoSBS_SCBS_J36IPMReset',
                'GoTurnReset',
                'GoTurnSettings',
                'GoUnlockMode',
                'ResetFOWSettings',
                'SelectBSMBuzzerVolume',
                'SelectBSMSystem',
                'SelectCautionSpeed',
                'SelectDRSS',
                'SelectDisplayInformation',
                'SelectDisplayInformationJ36',
                'SelectDisplayReset',
                'SelectHUDNavigation',
                'SelectHUDNavigationScreen',
                'SelectHUDStreet',
                'SelectHeadlightOffTimer',
                'SelectILB',
                'SelectInteriorLightTimeoutDoorClosed',
                'SelectInteriorLightTimeoutDoorOpen',
                'SelectLaneDepartureWarning',
                'SelectRVMBuzzerVolume',
                'SelectSLCaution',
                'SelectSLSign',
                'SelectSPIReset',
                'SelectSpeedAlarm',
                'SelectSpeedLimitInfo',
                'Set3FlashTurnSignal',
                'SetAFS',
                'SetAlarmTiming',
                'SetAutoDoorLockAT',
                'SetAutoDoorLockAT6',
                'SetAutoDoorLockMT',
                'SetAutoHeadlightSensitivity',
                'SetAutoRelockTimer',
                'SetBSMBuzzerVolume',
                'SetBSMSystem',
                'SetBSMVolume',
                'SetBuzzerSetting',
                'SetCHLT',
                'SetCautionSpeed',
                'SetDA',
                'SetDRSS',
                'SetDRSSDistance',
                'SetDaytimeRunningLights',
                'SetFOW',
                'SetFOWBuzzerVolume',
                'SetFOWDistance',
                'SetHBC',
                'SetHUDRotation',
                'SetHUDStreet',
                'SetHandsFreeLiftgate',
                'SetHeadlightOffTimer',
                'SetHeadlightOnWarning',
                'SetHudBrightness',
                'SetHudBrightnessCalibration',
                'SetHudBrightnessControl',
                'SetHudCalibration',
                'SetHudHeight',
                'SetHudNavigation',
                'SetHudOpenClose',
                'SetILB',
                'SetInteriorLightTimeoutDoorClosed',
                'SetInteriorLightTimeoutDoorOpen',
                'SetKeylessLockBeepVol',
                'SetLASAlert',
                'SetLASIntervention',
                'SetLASSound',
                'SetLASSoundBeep',
                'SetLASSoundRumble',
                'SetLASSoundVibration',
                'SetLASSoundVol',
                'SetLDWSBuzzerVolume',
                'SetLDWSRumbleVolume',
                'SetLDWSTiming',
                'SetLDWSWarning',
                'SetLHL',
                'SetMRCCDistanceControl',
                'SetParkingSensor',
                'SetRVMBuzzerVolume',
                'SetRainSensingWiper',
                'SetSBS',
                'SetSBSBuzzerVolume',
                'SetSBSDistance',
                'SetSCBS',
                'SetSCBSDistance_J36IPM',
                'SetSCBSMode_J36IPM',
                'SetSCBS_J36IPM',
                'SetSLC',
                'SetSLS_Center',
                'SetSLS_HUD',
                'SetSLS_WHUD',
                'SetSpeedAlarm',
                'SetSpeedAlarmOnOff',
                'SetTVMAutoViewStart',
                'SetTVMFrontViewDisplay',
                'SetTVMVehiclePathLine',
                'SetTurnSignalIndicatorVolume',
                'SetUnlockMode',
                'SetWalkAwayLock'
            ],
            messages: {
                AFS_Installed: ev(3328),
                AHBC_Installed: ev(3326),
                AutoDoorLockAT6_Installed: ev(3334),
                AutoDoorLockAT_Installed: ev(3337),
                AutoDoorLockMT_Installed: ev(3338),
                AutoDoorRelock_Installed: ev(3340),
                AutoWiper_Installed: ev(3309),
                BSMSystem_Status: ev(3282),
                BSM_Installed: ev(3260),
                BuzzerAnswerback_Installed: ev(3342),
                CHLT_Installed: ev(3335),
                DA_Installed: ev(3347),
                DRL_Installed: ev(3346),
                DRSS_Installed: ev(3262),
                FOW_Installed: ev(3258),
                Get3FlashTurnSignal: ev(3311),
                GetAFS: ev(3302),
                GetAutoDoorLockAT: ev(3303),
                GetAutoDoorLockAT6: ev(3304),
                GetAutoDoorLockMT: ev(3305),
                GetAutoHeadlightSensitivity: ev(3319),
                GetAutoRelockTimer: ev(3310),
                GetBSMBuzzerVolume: ev(3271),
                GetBuzzerSetting: ev(3274),
                GetCHLT: ev(3315),
                GetCautionSpeed: ev(3286),
                GetDA: ev(3254),
                GetDRL: ev(3312),
                GetDRSS: ev(3265),
                GetDRSSDistance: ev(3275),
                GetFOW: ev(3266),
                GetFOWBuzzerVolume: ev(3276),
                GetFOWDistance: ev(3270),
                GetHBC: ev(3301),
                GetHUDNavigation: ev(3250),
                GetHUDRotation: ev(3245),
                GetHUDStreet: ev(3249),
                GetHandsFreeLiftgate: ev(3307),
                GetHeadlightOffTimer: ev(3313),
                GetHeadlightOnWarning: ev(3314),
                GetILB: ev(3322),
                GetInteriorLightTimeoutDoorClosed: ev(3321),
                GetInteriorLightTimeoutDoorOpen: ev(3320),
                GetKeylessLockBeepVol: ev(3317),
                GetLASAlert: ev(3253),
                GetLASIntervention: ev(3252),
                GetLDWSBuzzerVolume: ev(3277),
                GetLDWSTiming: ev(3278),
                GetLDWSWarning: ev(3279),
                GetLHL: ev(3316),
                GetMRCCDistanceControl: ev(3295),
                GetRVMBuzzerVolume: ev(3272),
                GetRainSensingWiper: ev(3308),
                GetSBS: ev(3267),
                GetSBSBuzzerVolume: ev(3273),
                GetSBSDistance: ev(3268),
                GetSBS_SCBS_DistanceJ36IPM: ev(3281),
                GetSBS_SCBS_J36IPM: ev(3356),
                GetSCBS: ev(3269),
                GetSLC: ev(3285),
                GetSLS_Center: ev(3288),
                GetSLS_HUD: ev(3287),
                GetSpeedAlarm: ev(3298),
                GetTVMAutoViewStart: ev(3291),
                GetTVMFrontViewDisplay: ev(3293),
                GetTVMVehiclePathLine: ev(3292),
                GetTurnSignalIndicatorVolume: ev(3318),
                GetUnlockMode: ev(3300),
                GetWalkAwayLock: ev(3306),
                HBC_Installed: ev(3325),
                HUDBrightness: ev(3241),
                HUDBrightnessControl: ev(3243),
                HUDCalibration: ev(3244),
                HUDDisplay: ev(3240),
                HUDError: ev(3247),
                HUDHeight: ev(3239),
                HUDNavigation: ev(3242),
                HandsFreeLiftgate_Installed: ev(3330),
                HeadOffTimer_Installed: ev(3339),
                HeadlightAutoSensitivity_Installed: ev(3345),
                HeadlightON_Installed: ev(3333),
                HudType: ev(3233),
                Hud_ControlAllowed: ev(3246),
                Hud_Installed: ev(3238),
                ILB_Installed: ev(3354),
                IgnitionStatus: ev(3229),
                LAS_Installed: ev(3348),
                LDWSSound_Installed: ev(3327),
                LDW_Installed: ev(3261),
                LHL_Installed: ev(3336),
                LightTimeoutDoorClosed_Installed: ev(3344),
                LightTimeoutDoorOpen_Installed: ev(3343),
                MRCC_Installed: ev(3351),
                NAVIEquipped: ev(3236),
                NewBSM_Support: ev(3283),
                ParkingSensor_Installed: message('vehsettings/js/vehsettingsApp.js', 3255, [
                    'parkingSensorConfig'
                ]),
                RVM_Installed: ev(3259),
                SBS_Installed: ev(3257),
                SCBS_Installed: ev(3263),
                SpeedAlarm_Installed: ev(3355),
                TSRMode: ev(3235),
                TSRStatus: ev(3234),
                TVM_Installed: ev(3290),
                ThreeFlash_Installed: ev(3331),
                TurnSignalVolume_Installed: ev(3341),
                UnlockMode_Installed: ev(3332),
                WalkAway_Installed: ev(3329)
            },
            contexts: [
                'HUDTab',
                'HUDTabJ78',
                'HUDTabJ36',
                'HUDDisplayInformation',
                'HUDDisplayInformationJ36',
                'HUDStreetInformation',
                'HUDNavigation',
                'SafetyTab',
                'VehicleSettingsTab',
                'DRSS',
                'LAS',
                'LASSound',
                'LASTiming',
                'FOW',
                'LDWS',
                'SLI',
                'SLI_WHUD',
                'SLSign',
                'SLCaution',
                'SpeedAlarm',
                'CautionSpeed',
                'IntLightingBrightness',
                'LDWSTiming',
                'HeadlightOffTimer',
                'CHLT',
                'AutoHeadlightOn',
                'SBS',
                'SBS_SCBS',
                'SBS_SCBS_J36IPM',
                'SBS_SCBSReset_J36IPM',
                'SBS_SCBSResetProgress_J36IPM',
                'SBS_SCBSResetError_J36IPM',
                'RVMVolume',
                'Camera360View',
                'BSMVolume',
                'BSMSystem',
                'IntLightTimeoutDoorClosed',
                'IntLightTimeoutDoorOpen',
                'DoorLock',
                'DoorLockMode',
                'KeylessLockBeepVol',
                'DoorRelockTime',
                'UnlockMode',
                'TurnSettings',
                'Lighting',
                'DRSSReset',
                'DRSSResetProgress',
                'DRSSResetError',
                'SBSReset',
                'SBSResetProgress',
                'SBSResetError',
                'SBS_SCBSReset',
                'SBS_SCBSResetProgress',
                'SBS_SCBSResetError',
                'FOWReset',
                'FOWResetProgress',
                'FOWResetError',
                'LDWSReset',
                'LDWSResetProgress',
                'LDWSResetError',
                'LightingReset',
                'LightingResetProgress',
                'LightingResetError',
                'DoorLockReset',
                'DoorLockResetProgress',
                'DoorLockResetError',
                'TurnReset',
                'TurnProgress',
                'TurnResetError',
                'HUDReset',
                'HUDProgress',
                'HUDResetError',
                'HUDDisplayInfoReset',
                'HUDDisplayInfoResetProgress',
                'HUDDisplayInfoResetError',
                'LASReset',
                'LASResetProgress',
                'LASResetError',
                'SLIReset',
                'SLIResetProgress',
                'SLIResetError',
                'MRCC'
            ]
        },
        // GUI _messageTable of fmradioApp.js (line 961) and _contextTable (line 692). The GUI has no Idle context:
        // it ignores a ctxtChg to Idle (GuiFramework.js:741-745), problemsOf lets it pass.
        fmradio: {
            events: [
                'ForcedSeekNextStart',
                'ForcedSeekNextStop',
                'ForcedSeekPreviousStart',
                'ForcedSeekPreviousStop',
                'NoFavoriteSelected',
                'SelectAutoMemory',
                'SelectChangeGenre',
                'SelectClose',
                'SelectFMSettings',
                'SelectFavorites',
                'SelectFavoritesStation',
                'SelectGenreSeek',
                'SelectHDChannel',
                'SelectHDChannels',
                'SelectHDRadioOff',
                'SelectHDRadioOn',
                'SelectScan',
                'SelectSeekNext',
                'SelectSeekPrevious',
                'SelectSettings',
                'SelectSource',
                'SelectStationAll',
                'SelectStationGenre',
                'SelectStationList',
                'SelectStationName',
                'SelectTrafficAlert',
                'SelectTrafficAlertOff',
                'SelectTrafficAlertOn',
                'SelectTune',
                'SelectUpdateStationList',
                'SelectiTunesTagging',
                'StationFrequencyShortPress'
            ],
            // Events the GUI sends with the id in a variable, so that a scan of the source does not see them.
            eventsViaVariables: [
                'TuneUp',
                'TuneDown',
                'TurnOnAF',
                'TurnOffAF',
                'TurnOnREG',
                'TurnOffREG'
            ],
            messages: {
                // The GUI keeps the object as this._cachedRadioDetails; it reads freq, stationName, relayName,
                // nickName and operationMode in the handler (fmradioApp.js:1676-1679) and picode at 2562.
                RadioTunerStatus: message(
                    'fmradio/js/fmradioApp.js',
                    963,
                    [
                        'radioTunerStatus.freq',
                        'radioTunerStatus.stationName',
                        'radioTunerStatus.relayName',
                        'radioTunerStatus.nickName',
                        'radioTunerStatus.operationMode',
                        'radioTunerStatus.picode'
                    ],
                    {
                        alias: { radioTunerStatus: '_cachedRadioDetails' },
                        enums: {
                            'radioTunerStatus.operationMode': [
                                'NORMAL_MODE',
                                'SEEK_UP_MODE',
                                'SEEK_DOWN_MODE',
                                'SCAN_UP_MODE',
                                'SCAN_RECEIVE_MODE'
                            ]
                        }
                    }
                ),
                RegionInformation: message('fmradio/js/fmradioApp.js', 964, ['region'], {
                    alias: { '': '_cachedRegionInfo' },
                    enums: { region: ['REGION_EU'] }
                }),
                SettingStatus: message(
                    'fmradio/js/fmradioApp.js',
                    962,
                    ['setting_type', 'setting_mode'],
                    {
                        alias: { '': '_cachedOnOffStatus' },
                        enums: {
                            setting_type: ['AF_SETTING', 'REG_SETTING', 'TA_SETTING'],
                            setting_mode: ['ON', 'OFF']
                        }
                    }
                ),
                ScanStatus: message('fmradio/js/fmradioApp.js', 977, ['ScanOn']),
                // The GUI ignores "NONE" and asks the DBAPI for the metadata on any other value; the values
                // are the ones of RADIO_PSD_metadata_status_e in libjciuiafmradio.so (not in the GUI).
                MetaDataInformation: message('fmradio/js/fmradioApp.js', 965, ['metaDataStatus'], {
                    enums: { metaDataStatus: ['PSD_TEXT_UPDATED'] },
                    enumsFromNative: true
                }),
                StationListStatusInfo: message(
                    'fmradio/js/fmradioApp.js',
                    967,
                    ['StationListStatus'],
                    { enums: { StationListStatus: ['AVAILABLE'] } }
                ),
                PtyStatus: message('fmradio/js/fmradioApp.js', 969, ['received_pty'], {
                    alias: { '': '_cachedPtyInfo' }
                })
            },
            contexts: [
                'NowPlaying',
                'Tune',
                'StationList',
                'GenreList',
                'AutoMemory',
                'Settings',
                'HDChannels',
                'GenreSeek',
                'ChangeGenre',
                'TADialog',
                'TADialogAudio',
                'AreaPresetJP',
                'StationListJP'
            ]
        },
        // GUI _messageTable of amradioApp.js (line 641) and _contextTable (line 481). The messages of
        // the other regions (HD, tagging, Japan) are left out: the server never sends them.
        amradio: {
            events: [
                'ForcedSeekNextStart',
                'ForcedSeekNextStop',
                'ForcedSeekPreviousStart',
                'ForcedSeekPreviousStop',
                'NoFavoriteSelected',
                'SelectAutoMemory',
                'SelectChangeStation',
                'SelectFavorites',
                'SelectFavoritesAudio',
                'SelectFavoritesStation',
                'SelectHD',
                'SelectScan',
                'SelectSeekNext',
                'SelectSeekPrevious',
                'SelectSettings',
                'SelectSource',
                'SelectStationFrequency',
                'SelectStationList',
                'SelectTafficalert',
                'SelectTrafficAlertOff',
                'SelectTrafficAlertOn',
                'SelectTune',
                'SelectUpdateStationList',
                'SelectiTunesTagging',
                'StationFrequencyShortPress'
            ],
            // Sent with the id in a variable (list items and the dial), so that a scan of the source does not see them.
            eventsViaVariables: ['TuneUp', 'TuneDown', 'UpdateAutoMemory'],
            messages: {
                // The GUI keeps the object as this._cachedRadioDetails; the handler reads freq (also -1,
                // which clears the display), stationName, relayName, nickName and operationMode.
                RadioTunerStatus: message(
                    'amradio/js/amradioApp.js',
                    642,
                    [
                        'radioTunerStatus.freq',
                        'radioTunerStatus.stationName',
                        'radioTunerStatus.relayName',
                        'radioTunerStatus.nickName',
                        'radioTunerStatus.operationMode'
                    ],
                    {
                        alias: { radioTunerStatus: '_cachedRadioDetails' },
                        // The values are the ones of RADIO_operation_mode_e in libjciuiaamradio.so; the
                        // GUI compares only AUTO_M_MODE.
                        enums: {
                            'radioTunerStatus.operationMode': [
                                'NORMAL_MODE',
                                'SEEK_UP_MODE',
                                'SEEK_DOWN_MODE',
                                'SCAN_UP_MODE',
                                'SCAN_RECEIVE_MODE',
                                'AUTO_M_MODE'
                            ]
                        },
                        enumsFromNative: true
                    }
                ),
                RegionInformation: message('amradio/js/amradioApp.js', 643, ['region'], {
                    enums: { region: ['REGION_EU'] }
                }),
                AutoMStatusInfo: message('amradio/js/amradioApp.js', 645, ['AutoMStatus'], {
                    enums: { AutoMStatus: ['UPDATING', 'AVAILABLE'] }
                }),
                TAStatusInfo: message('amradio/js/amradioApp.js', 647, ['taStatus'], {
                    enums: { taStatus: ['TA_ON', 'TA_OFF'] }
                }),
                ScanStatus: message('amradio/js/amradioApp.js', 657, ['ScanOn'])
            },
            contexts: [
                'NowPlaying',
                'Tune',
                'AutoMemory',
                'StationListJP',
                'AreaPresetJP',
                'TrafficAlert'
            ]
        },
        // GUI _messageTable of cdApp.js (line 515) and _contextTable (line 404). Not sent: AlbumArt (the
        // GUI never shows it), CurrentMetaData (a typical audio disc has no CD-Text), the voice and the
        // metadata notifications, Go_Back_CD_Event.
        cd: {
            events: [
                'GoSettings',
                'HandleStartScan',
                'HandleStopScan',
                'SelectAudioFileName',
                'SelectCurrentFolder',
                'SelectFolderName',
                'SelectRepeatData',
                'SelectRepeatMusic',
                'SelectRootFolder',
                'SelectShuffleData',
                'SelectShuffleMusic',
                'SelectSource',
                'SelectTrackList',
                'SelectTrackNumber'
            ],
            messages: {
                DiscType: message('cd/js/cdApp.js', 516, ['type'], {
                    enums: { type: ['AudioCD', 'DataCD'] }
                }),
                ClearMetadata: message('cd/js/cdApp.js', 520, []),
                RepeatSetting: message('cd/js/cdApp.js', 521, ['repeatSetting'], {
                    enums: { repeatSetting: ['RepeatOff', 'RepeatTrack', 'RepeatFolder'] }
                }),
                ShuffleSetting: message('cd/js/cdApp.js', 522, ['shuffleSetting'], {
                    enums: { shuffleSetting: ['ShuffleOff', 'ShuffleDisk', 'ShuffleFolder'] }
                }),
                OperationStatus: message('cd/js/cdApp.js', 523, ['status.operationStatus'], {
                    alias: { status: '_cachedOperationStatus' },
                    enumsFromNative: true,
                    enums: {
                        'status.operationStatus': [
                            'NoStatus',
                            'EjectingDisc',
                            'DiscEjected',
                            'LoadingDisc',
                            'ReadingDisc',
                            'Playing',
                            'Paused',
                            'Rewind',
                            'FastForward',
                            'TrackChanged',
                            'Scanning',
                            'Standby'
                        ]
                    }
                }),
                CurrentMetaData: message(
                    'cd/js/cdApp.js',
                    524,
                    [
                        'status.trackMetadata.songName',
                        'status.trackMetadata.artistName',
                        'status.trackMetadata.albumName',
                        'status.trackMetadata.folderName'
                    ],
                    { alias: { status: '_cachedCurrentMeta' } }
                ),
                TotalTrackNumber: message('cd/js/cdApp.js', 525, ['number']),
                UserSelection: message('cd/js/cdApp.js', 526, [
                    'content.Selection_Name',
                    'content.DiscIsCDDA',
                    'content.FolderIsRoot'
                ]),
                TimedSbn_Notification: message('cd/js/cdApp.js', 527, ['notification'], {
                    enums: {
                        notification: ['DiscInserted', 'DiscLoading', 'EjectingDisc', 'EjectedDisc']
                    }
                }),
                CurrentTrackPlayStatus: message(
                    'cd/js/cdApp.js',
                    528,
                    [
                        'status.currentTrackNumber',
                        'status.length.hours',
                        'status.length.minutes',
                        'status.length.seconds',
                        'status.elapsed.hours',
                        'status.elapsed.minutes',
                        'status.elapsed.seconds'
                    ],
                    {
                        // The GUI hands status.length and status.elapsed to _formatTime(time)
                        alias: {
                            status: '_cachedCurrentTrackPlayStatus',
                            'status.length': 'time',
                            'status.elapsed': 'time'
                        }
                    }
                )
            },
            contexts: [
                'NowPlaying',
                'TrackList',
                'ContentList',
                'DiscErrorNotification',
                'MechanicalErrorNotification'
            ]
        },
        // GUI _messageTable of usbaudioApp.js (line 2357) and _contextTable (line 1966). Sent: the
        // connection of a stick, the selected device, the Now Playing screen and the list screens. Not
        // sent (routing.js has the reasons): the errors, More Like This, DbUpdate, the Apple devices.
        usbaudio: {
            events: [
                'BrowseAlbumArtist',
                'BrowseAlbumDisambiguate',
                'BrowseAll',
                'BrowseArtistAlbum',
                'BrowseArtistAlbumCount',
                'BrowseArtistGUI',
                'BrowseAudiobook',
                'BrowseFolder',
                'BrowseGenre',
                'BrowseParentId',
                'BrowsePlaylist',
                'BrowsePodcast',
                'ChooseAlbumArtist',
                'DisambiguationArtistAlbumComplete',
                'EmptyPlayingList',
                'GenerateMoreLikeThis',
                'PlayAlbumDisambiguate',
                'PlayAlbums',
                'PlayAnyAlbum',
                'PlayAnyArtist',
                'PlayAppleMusicRadioIndex',
                'PlayAppleMusicRadios',
                'PlayArtists',
                'PlayAudiobooks',
                'PlayChapterIndex',
                'PlayEpisodeIndex',
                'PlayFolder',
                'PlayFolders',
                'PlayGenre',
                'PlayGenres',
                'PlayPausePress',
                'PlayPauseRelease',
                'PlayPlaylist',
                'PlayPlaylists',
                'PlayPodcast',
                'PlayPodcasts',
                'PlaySongIndex',
                'PlaySongs',
                'PlaybackJumpToPosition',
                'RandomPlayPress',
                'RandomPlayRelease',
                'Repeat',
                'RepeatPress',
                'RepeatRelease',
                'ScanNextTrackPress',
                'ScanNextTrackRelease',
                'ScanPreviousTrackPress',
                'ScanPreviousTrackRelease',
                'SelectRootFolder',
                'SelectSettings',
                'SelectSourceMenu',
                'SetAudiobookType',
                'Shuffle',
                'SongList'
            ],
            // The root menu items (appData of their list, sent through a variable by the click callback)
            eventsViaVariables: [
                'BrowseAlbums',
                'BrowseArtists',
                'BrowseFolders',
                'BrowseGenres',
                'BrowsePlaylists',
                'BrowseSongs'
            ],
            messages: {
                TimedSbn_ConnectionStatus: message(
                    'usbaudio/js/usbaudioApp.js',
                    2364,
                    ['status', 'usb', 'name', 'deviceId', 'type'],
                    {
                        optional: ['reason'],
                        enums: {
                            status: ['Connected', 'Disconnected'],
                            usb: ['A', 'B'],
                            type: ['UMASS'],
                            reason: ['User']
                        }
                    }
                ),
                DeviceSelected: message('usbaudio/js/usbaudioApp.js', 2358, ['deviceId']),
                FolderBrowsingPossible: message('usbaudio/js/usbaudioApp.js', 2373, ['deviceId']),
                MetadataBrowsingPossible: message('usbaudio/js/usbaudioApp.js', 2374, [
                    'deviceId',
                    'isEmpty',
                    'isEmptyRadio'
                ]),
                NowPlayingData: message(
                    'usbaudio/js/usbaudioApp.js',
                    2361,
                    [
                        'filters.filterEnum',
                        'filters.idLevel1',
                        'filters.idLevel2',
                        'filters.idLevel3',
                        'trackId',
                        'trackIdOffSetInList',
                        'playListName',
                        'repeatMode',
                        'shuffleMode'
                    ],
                    {
                        enums: {
                            repeatMode: [
                                'USBM_REPEAT_MODE_NONE',
                                'USBM_REPEAT_MODE_ONE',
                                'USBM_REPEAT_MODE_ALL'
                            ],
                            shuffleMode: ['USBM_SHUFFLE_MODE_NONE', 'USBM_SHUFFLE_MODE_TRACKS']
                        }
                    }
                ),
                ObjectInfo: message('usbaudio/js/usbaudioApp.js', 2360, [
                    'trackIndex',
                    'trackIdOffSetInList',
                    'title',
                    'artist',
                    'album',
                    'genre'
                ]),
                PlaybackStatus: message('usbaudio/js/usbaudioApp.js', 2359, [
                    'deviceId',
                    'trackDuration',
                    'elapsedTime'
                ]),
                PlayerState: message('usbaudio/js/usbaudioApp.js', 2362, ['playerState'], {
                    enums: { playerState: ['PLAY', 'PAUSE', 'STOPED'] }
                }),
                CoverArt: message('usbaudio/js/usbaudioApp.js', 2363, ['path']),
                // The handler keeps the whole payload as this._cacheRepeatShuffleState and reads repeat and
                // shuffle from it.
                RepeatShuffleStatus: message(
                    'usbaudio/js/usbaudioApp.js',
                    2365,
                    ['repeat', 'shuffle'],
                    {
                        alias: { '': '_cacheRepeatShuffleState' },
                        enums: {
                            repeat: [
                                'USBM_REPEAT_MODE_NONE',
                                'USBM_REPEAT_MODE_ONE',
                                'USBM_REPEAT_MODE_ALL'
                            ],
                            shuffle: ['USBM_SHUFFLE_MODE_NONE', 'USBM_SHUFFLE_MODE_TRACKS']
                        }
                    }
                ),
                ClearTrackMetadata: message('usbaudio/js/usbaudioApp.js', 2370, []),
                // The title of a playlist or folder list that plays (the GUI adds "/" to a folder)
                SendScreenTitle: message('usbaudio/js/usbaudioApp.js', 2371, [
                    'category',
                    'screenTitle'
                ]),
                // The row that the song list focuses (the GUI keeps it for the path)
                SetSongsListIndex: message('usbaudio/js/usbaudioApp.js', 2369, ['path', 'index']),
                // The GUI counts the albums of the artist and answers BrowseArtistAlbumCount
                BrowseArtistAlbumsInfo: message('usbaudio/js/usbaudioApp.js', 2376, [
                    'path',
                    'genreId',
                    'artistId'
                ])
            },
            contexts: [
                'USBAudio',
                'Playlists',
                'Podcasts',
                'Audiobooks',
                'Episodes',
                'Chapters',
                'Genres',
                'Artists',
                'Albums',
                'Songs',
                'AppleMusicRadios',
                'Folders',
                'NowPlaying',
                'ErrorCondition',
                'AlbumBrowseDisambiguation',
                'AlbumPlayDisambiguation'
            ]
        },
        // GUI _messageTable of auxinApp.js (line 105) and _contextTable (line 77).
        auxin: {
            events: ['SelectSource', 'SelectSettings'],
            messages: {
                Sbn_DeviceStatus: message('auxin/js/auxinApp.js', 106, ['status'])
            },
            contexts: ['AuxInActive']
        },
        // The phone applications, partly emulated (analysis 29). The rows are the ones the server sends: the
        // status bar notifications of an error that comes while the application has no focus. The lists, the
        // player and the shout dialogs of Aha, and the shows of Stitcher, are not sent.
        aharadio: {
            events: [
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
                'SelectSetup',
                'SelectShout',
                'SelectSource',
                'SelectThumbsDown',
                'SelectThumbsUp',
                'StartShout',
                'TriggerDisplayReconnecting'
            ],
            messages: {
                TimedSbn_ErrorMaintenance: message('aharadio/js/aharadioApp.js', 877, []),
                TimedSbn_ErrorMobileDevice: message('aharadio/js/aharadioApp.js', 878, []),
                TimedSbn_ErrorNoNetworkConnection: message('aharadio/js/aharadioApp.js', 879, []),
                TimedSbn_ErrorNetworkConnectionLost: message('aharadio/js/aharadioApp.js', 880, [])
            },
            contexts: [
                'SplashScreen',
                'NowPlaying',
                'LBSDetail',
                'AhaMainMenu',
                'Episodes',
                'ErrorCondition',
                'NoDevice',
                'ShoutCountDown',
                'ShoutRecording',
                'ShoutLimit',
                'ReconnectingBtDevice'
            ]
        },
        stitcher: {
            events: [
                'FavoriteThis',
                'RequestMore',
                'SaveFavorites',
                'SelectSettings',
                'SelectSource',
                'SelectStation',
                'SelectStationList',
                'Skip',
                'ThumbsDown',
                'ThumbsUp',
                'TriggerDisplayReconnecting'
            ],
            messages: {
                TimedSbn_ErrorCondition: message('stitcher/js/stitcherApp.js', 435, ['errorID'], {
                    enums: {
                        errorID: [
                            'NoConnection',
                            'ConnectionLost',
                            'MobileDeviceError',
                            'StitcherNotFound',
                            'NotLoggedIn'
                        ]
                    }
                })
            },
            contexts: [
                'Loading',
                'NowPlayingOnDemand',
                'StationList',
                'ManageCustomFavorites',
                'ErrorCondition',
                'ReconnectingBtDevice'
            ]
        }
    }
};

// The paths of every value in a payload; an array or a primitive is one value.
function leafPaths(value, prefix = '') {
    if (value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length) {
        return Object.entries(value).flatMap(([key, inner]) =>
            leafPaths(inner, prefix ? `${prefix}.${key}` : key)
        );
    }
    return [prefix];
}

function valueAt(payload, path) {
    return path
        .split('.')
        .reduce((value, key) => (value == null ? undefined : value[key]), payload);
}

// One text per problem found in the messages the server sent (the parsed frames of mockWs).
function problemsOf(sent) {
    const problems = [];
    sent.forEach((frame, index) => {
        const app = CONTRACT.apps[frame.uiaId];
        if (!app) {
            return;
        }
        if (
            frame.msgType === 'ctxtChg' &&
            frame.ctxtId !== 'Idle' &&
            !app.contexts.includes(frame.ctxtId)
        ) {
            problems.push(`#${index} ${frame.uiaId}/${frame.ctxtId}: the GUI has no such context`);
        }
        if (frame.msgType !== 'msg') {
            return;
        }
        const where = `#${index} ${frame.uiaId}/${frame.msgId}`;
        const row = app.messages[frame.msgId];
        if (!row) {
            problems.push(
                `${where}: the GUI reads no such message (or it is missing in the contract table)`
            );
            return;
        }
        const payload = frame.params && frame.params.payload;
        for (const path of row.reads) {
            if (valueAt(payload, path) === undefined) {
                problems.push(`${where}: payload.${path} is missing (read at ${row.cite})`);
            }
        }
        for (const [path, allowed] of Object.entries(row.enums || {})) {
            const value = valueAt(payload, path);
            if (value !== undefined && !allowed.includes(value)) {
                problems.push(
                    `${where}: payload.${path} is ${JSON.stringify(value)}, not one of ${allowed.join(', ')} (${row.cite})`
                );
            }
        }
        for (const path of leafPaths(payload).filter((leaf) => leaf)) {
            const known = [...row.reads, ...(row.optional || [])];
            if (!known.some((read) => path === read || path.startsWith(read + '.'))) {
                problems.push(`${where}: payload.${path} is not read by the GUI (${row.cite})`);
            }
        }
    });
    return problems;
}

// The problems of the params of one DBAPI reply, as a list of texts.
function problemsOfDbapiReply(api, methodName, params) {
    const row = CONTRACT.dbapi[`${api}.${methodName}`];
    if (!row) {
        return [`${api}.${methodName}: no such method in the contract table`];
    }
    const where = `${api}.${methodName}`;
    const allowed = params.eCode === 0 ? [...row.reads, ...row.native] : ['eCode', 'eStr'];
    const required = params.eCode === 0 ? row.reads : ['eCode'];
    const problems = [
        ...required
            .filter((key) => params[key] === undefined)
            .map((key) => `${where}: params.${key} is missing (read at ${row.cite})`),
        ...Object.keys(params)
            .filter((key) => !allowed.includes(key))
            .map((key) => `${where}: params.${key} is not read by the GUI (${row.cite})`)
    ];
    for (const [path, keys] of params.eCode === 0 ? Object.entries(row.items) : []) {
        (params[path] || []).forEach((item, index) => {
            for (const key of keys.filter((candidate) => item[candidate] === undefined)) {
                problems.push(`${where}: ${path}[${index}].${key} is missing`);
            }
            for (const key of Object.keys(item).filter((candidate) => !keys.includes(candidate))) {
                problems.push(`${where}: ${path}[${index}].${key} is not read by the GUI`);
            }
        });
    }
    return problems;
}

// Fails with every problem listed. `params` is the params of one reply of the DBAPI responder.
function assertDbapiReply(api, methodName, params) {
    const problems = problemsOfDbapiReply(api, methodName, params);
    assert.equal(problems.length, 0, `\n${problems.join('\n')}`);
}

// Fails with every problem listed. `sent` is the `messages` of a mockWs.
function assertSendMatches(sent) {
    const problems = problemsOf(sent);
    assert.equal(problems.length, 0, `\n${problems.join('\n')}`);
}

module.exports = {
    CONTRACT,
    problemsOf,
    assertSendMatches,
    problemsOfDbapiReply,
    assertDbapiReply
};
