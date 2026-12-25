"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.shutterDownLiving = shutterDownLiving;
const schedule = __importStar(require("node-schedule"));
const shutterAlarm_1 = require("./shutterAlarm");
const setShutter_1 = require("./setShutter");
const isSummerTime_1 = require("./isSummerTime");
const windowLevel_1 = require("./windowLevel");
/**
 * @param [d]
 */
function getDate(d) {
    d = d || new Date();
    return `${(`0${d.getHours()}`).slice(-2)}:${(`0${d.getMinutes()}`).slice(-2)}`;
}
async function driveshutterDownLiving(adapter, downTimeLiving, autoLivingStr, shutterSettings, livingType, driveDelayUpLiving, timeoutLivingAuto) {
    if (shutterSettings) {
        const resLiving = shutterSettings.filter((d) => d.typeDown == livingType); // Filter Area Living or living-auto
        const result = resLiving.filter((d) => d.enabled === true || d.enabled === 'true'); // Filter enabled
        let number = 0;
        if (livingType == 'living') {
            for (let i = 0; i < result.length; i++) {
                number++;
            }
            timeoutLivingAuto = number * driveDelayUpLiving;
        }
        for (let i = 0; i < result.length; i++) {
            for (let s = 0; s < shutterSettings.length; s++) {
                if (shutterSettings[s].shutterName == result[i].shutterName) {
                    const inSummerNotDown = await (0, isSummerTime_1.CheckInSummerNotDown)(adapter, shutterSettings[s]);
                    const XmasLevel = await (0, isSummerTime_1.GetXmasLevel)(adapter, shutterSettings[s]);
                    let targetLevel2Set = 0;
                    let downAction = 'down';
                    const pendingAlarm = await (0, shutterAlarm_1.checkPendingAlarm)(adapter, shutterSettings[s]);
                    const statusAlarmFrost = await (0, shutterAlarm_1.checkFrostAlarm)(adapter, shutterSettings[s]);
                    if (getDate() < adapter.config.betweenPositionTime) {
                        // between Position Level
                        targetLevel2Set = shutterSettings[s].betweenPosition == true ? parseFloat(String(shutterSettings[s].betweenPositionLevel)) : parseFloat(String(shutterSettings[s].heightDown));
                        downAction = shutterSettings[s].betweenPosition == true ? 'middle' : 'down';
                    }
                    else {
                        targetLevel2Set = parseFloat(String(shutterSettings[s].heightDown));
                        downAction = 'down';
                    }
                    //xmas level or standard down level
                    targetLevel2Set = XmasLevel > -1 ? XmasLevel : targetLevel2Set;
                    downAction = XmasLevel > -1 ? 'Xmas' : downAction;
                    // position to return to after an alarm - stored below only if the shutter is really driven (or waits for an alarm)
                    const alarmTriggerLevel = targetLevel2Set;
                    const alarmTriggerAction = downAction;
                    // overwrite target position and downAction if frost alarm is set.
                    if (statusAlarmFrost == true &&
                        shutterSettings[s].enableAlarmFrost == true &&
                        downAction != 'Xmas') {
                        targetLevel2Set = parseFloat(String(adapter.config.alarmFrostLevel));
                        downAction = 'frost';
                    }
                    if (!inSummerNotDown) {
                        const nameDevice = shutterSettings[s].shutterName.replace(/[.;, ]/g, '_');
                        const _autoDownState = await adapter.getStateAsync(`shutters.autoDown.${nameDevice}`).catch((e) => adapter.log.warn(e));
                        if (_autoDownState?.val === true) {
                            shutterSettings[s].alarmTriggerLevel = alarmTriggerLevel;
                            shutterSettings[s].alarmTriggerAction = alarmTriggerAction;
                            if (pendingAlarm == false) {
                                const _triggerState = shutterSettings[s].triggerID != '' ? await adapter.getForeignStateAsync(shutterSettings[s].triggerID).catch((e) => adapter.log.warn(e)) : null;
                                const mustValue = (`${shutterSettings[s].triggerState}`);
                                const mustValueTilted = shutterSettings[s].triggerStateTilted == 'none' ? (`${shutterSettings[s].triggerState}`) : (`${shutterSettings[s].triggerStateTilted}`);
                                const currentValue = _triggerState?.val !== null && _triggerState?.val !== undefined ? (`${_triggerState.val}`) : '';
                                if (currentValue === mustValue ||
                                    currentValue === mustValueTilted ||
                                    (currentValue != mustValue &&
                                        currentValue != mustValueTilted &&
                                        shutterSettings[s].autoDrive != 'onlyUp' &&
                                        shutterSettings[s].autoDrive != 'off')) {
                                    const _shutterState = await adapter.getForeignStateAsync(shutterSettings[s].name).catch((e) => adapter.log.warn(e));
                                    if (_shutterState?.val !== null && _shutterState?.val !== undefined &&
                                        Math.round(_shutterState.val / adapter.config.shutterStateRound) * adapter.config.shutterStateRound != targetLevel2Set) {
                                        shutterSettings[s].currentHeight = targetLevel2Set;
                                        shutterSettings[s].currentAction = downAction;
                                        shutterSettings[s].lastAutoAction = 'Down_LivingTime';
                                        shutterSettings[s].triggerHeight = targetLevel2Set; // reset Trigger
                                        shutterSettings[s].triggerAction = downAction; // reset Trigger
                                        await (0, setShutter_1.setShutterState)(adapter, shutterSettings, shutterSettings[s], targetLevel2Set, nameDevice, 'Living down #17');
                                        adapter.log.debug(`last automatic Action for ${shutterSettings[s].shutterName}: ${shutterSettings[s].lastAutoAction}`);
                                        adapter.log.debug(`shutterDownLiving #1 ${shutterSettings[s].shutterName} old height: ${shutterSettings[s].oldHeight}% new height: ${targetLevel2Set}%`);
                                    }
                                    else if (_shutterState?.val !== null && _shutterState?.val !== undefined &&
                                        Math.round(_shutterState.val / adapter.config.shutterStateRound) * adapter.config.shutterStateRound == targetLevel2Set) {
                                        shutterSettings[s].currentHeight = targetLevel2Set;
                                        shutterSettings[s].currentAction = downAction;
                                        await (0, setShutter_1.setShutterInfo)(adapter, shutterSettings, shutterSettings[s], nameDevice);
                                        adapter.log.debug(`shutterDownLiving #1 ${shutterSettings[s].shutterName} already down at: ${targetLevel2Set}% - setting current action: ${shutterSettings[s].currentAction}`);
                                    }
                                    // the shutter is closed first and only then moved to the ventilation height
                                    (0, windowLevel_1.driveWindowLevel)(adapter, shutterSettings, shutterSettings[s], targetLevel2Set, downAction, nameDevice)
                                        .catch((e) => adapter.log.warn(`#driveWindowLevel: ${e}`));
                                }
                                else if (shutterSettings[s].triggerID == '') {
                                    const _shutterState = await adapter.getForeignStateAsync(shutterSettings[s].name).catch((e) => adapter.log.warn(e));
                                    if (_shutterState?.val !== null && _shutterState?.val !== undefined &&
                                        Math.round(_shutterState.val / adapter.config.shutterStateRound) * adapter.config.shutterStateRound != targetLevel2Set) {
                                        shutterSettings[s].currentHeight = targetLevel2Set;
                                        shutterSettings[s].currentAction = downAction;
                                        shutterSettings[s].lastAutoAction = 'Down_LivingTime';
                                        await (0, setShutter_1.setShutterState)(adapter, shutterSettings, shutterSettings[s], targetLevel2Set, nameDevice, 'Living down #18');
                                        adapter.log.debug(`last automatic Action for ${shutterSettings[s].shutterName}: ${shutterSettings[s].lastAutoAction}`);
                                        adapter.log.debug(`shutterDownLiving #2 ${shutterSettings[s].shutterName} old height: ${shutterSettings[s].oldHeight}% new height: ${targetLevel2Set}%`);
                                    }
                                    else if (_shutterState?.val !== null && _shutterState?.val !== undefined &&
                                        Math.round(_shutterState.val / adapter.config.shutterStateRound) * adapter.config.shutterStateRound == targetLevel2Set) {
                                        shutterSettings[s].currentHeight = targetLevel2Set;
                                        shutterSettings[s].currentAction = downAction;
                                        await (0, setShutter_1.setShutterInfo)(adapter, shutterSettings, shutterSettings[s], nameDevice);
                                        adapter.log.debug(`shutterDownLiving #2 ${shutterSettings[s].shutterName} already down at: ${targetLevel2Set}% - setting current action: ${shutterSettings[s].currentAction}`);
                                    }
                                }
                                else if (currentValue != mustValue &&
                                    currentValue != mustValueTilted &&
                                    shutterSettings[s].driveAfterClose == true) {
                                    const _shutterState = await adapter.getForeignStateAsync(shutterSettings[s].name).catch((e) => adapter.log.warn(e));
                                    if (_shutterState?.val !== null && _shutterState?.val !== undefined &&
                                        Math.round(_shutterState.val / adapter.config.shutterStateRound) * adapter.config.shutterStateRound != targetLevel2Set) {
                                        shutterSettings[s].triggerHeight = targetLevel2Set;
                                        shutterSettings[s].triggerAction = downAction;
                                        adapter.log.info(`#19 Will close ID: ${shutterSettings[s].shutterName} value: ${targetLevel2Set}%` + ` after the window has been closed `);
                                        adapter.log.debug(`save new trigger height: ${shutterSettings[s].triggerHeight}%`);
                                        adapter.log.debug(`save new trigger action: ${shutterSettings[s].triggerAction}`);
                                    }
                                }
                                await adapter.delay(driveDelayUpLiving);
                            }
                            else {
                                adapter.log.info(`Down living not moving now due to active alarm: ${shutterSettings[s].shutterName} value: ${targetLevel2Set}%`);
                            }
                        }
                    }
                }
            }
        }
        // start living-auto after drive living shutter
        if (autoLivingStr == true && livingType == 'living') {
            await adapter.delay(timeoutLivingAuto);
            livingType = 'living-auto';
            void driveshutterDownLiving(adapter, downTimeLiving, autoLivingStr, shutterSettings, livingType, driveDelayUpLiving, timeoutLivingAuto);
        }
        else {
            return (shutterSettings);
        }
    }
}
async function shutterDownLiving(adapter, downTimeLiving, autoLivingStr, shutterSettings) {
    adapter.log.debug('shutterDownLiving');
    const driveDelayUpLiving = adapter.config.driveDelayUpLiving != 0 ? adapter.config.driveDelayUpLiving * 1000 : 20;
    downTimeLiving = downTimeLiving == undefined ? adapter.config.W_shutterDownLiving : downTimeLiving;
    const livingType = 'living';
    const downTime = downTimeLiving.split(':');
    const timeoutLivingAuto = 0;
    schedule.cancelJob('shutterDownLiving');
    const downLiving = schedule.scheduleJob('shutterDownLiving', `${downTime[1]} ${downTime[0]} * * *`, async function () {
        void driveshutterDownLiving(adapter, downTimeLiving, autoLivingStr, shutterSettings, livingType, driveDelayUpLiving, timeoutLivingAuto);
    });
}
//# sourceMappingURL=shutterDownLiving.js.map