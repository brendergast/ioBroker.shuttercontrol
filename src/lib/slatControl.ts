import type { ShutterSettings, ShutterValue } from './types';

/** Allowed deviation (percent) between the target level and the actual level of the shutter */
const HEIGHT_TOLERANCE = 1;
/** Upper limit for the wait for the shutter level, so the slats are set even if the level is never reached exactly */
const MAX_HEIGHT_WAIT = 5 * 60 * 1000;
/** Lower limit of the check intervals */
const MIN_INTERVAL = 100;

// number of the latest drive per slat state - an older drive that is still waiting is outdated and gives up
const latestDrive = new Map<string, number>();

/**
 * Converts a configured value into a number.
 *
 * @param value configured value
 * @param fallback value for an empty or invalid setting
 * @returns the number or the fallback
 */
function toNumber<T>(value: ShutterValue | undefined | null, fallback: T): number | T {
    const num = parseFloat(String(value));
    return Number.isFinite(num) ? num : fallback;
}

/**
 * Determines the slat position that belongs to the current action of the shutter.
 *
 * @param settings settings of the shutter
 * @returns slat position or null if none is configured
 */
export function getSlatTarget(settings: ShutterSettings): number | null {
    switch (settings.currentAction) {
        case 'up':
            return toNumber(settings.slatHeightUp, null);
        case 'sunProtect':
        case 'OpenInSunProtect':
        case 'manu_sunProtect':
            return toNumber(settings.slatHeightDownSun, null);
        default:
            // down, middle, Xmas and all other actions (alarms, triggered, Manu_Mode, ...)
            return toNumber(settings.slatHeightDown, null);
    }
}

/**
 * Waits until the actual level of the shutter has reached the target level.
 * Without a configured state for the actual level there is no wait.
 *
 * @param adapter adapter instance
 * @param settings settings of the shutter
 * @param targetHeight target level of the shutter
 * @param isOutdated returns true as soon as the shutter got a newer command
 */
async function waitForHeight(
    adapter: ioBroker.Adapter,
    settings: ShutterSettings,
    targetHeight: number,
    isOutdated: () => boolean,
): Promise<void> {
    if (!settings.heightCurrentId) {
        return;
    }
    const interval = Math.max(MIN_INTERVAL, toNumber(settings.heightWaitTimeout, 1000));
    const start = Date.now();

    while (Date.now() - start < MAX_HEIGHT_WAIT) {
        const state = await adapter.getForeignStateAsync(settings.heightCurrentId);
        if (isOutdated() || state?.val === null || state?.val === undefined) {
            return;
        }
        if (Math.abs(parseFloat(String(state.val)) - targetHeight) <= HEIGHT_TOLERANCE) {
            return;
        }
        await adapter.delay(interval);
        if (isOutdated()) {
            return;
        }
    }
    adapter.log.warn(
        `${settings.shutterName}: level ${targetHeight}% was not reached within 5 minutes - the slats are set anyway`,
    );
}

/**
 * Waits until the actuator has acknowledged the previous slat command.
 *
 * @param adapter adapter instance
 * @param settings settings of the shutter
 * @param isOutdated returns true as soon as the shutter got a newer command
 */
async function waitForSlatAck(
    adapter: ioBroker.Adapter,
    settings: ShutterSettings,
    isOutdated: () => boolean,
): Promise<void> {
    const timeout = toNumber(settings.slatWaitTimeout, 30000);
    const interval = Math.max(MIN_INTERVAL, toNumber(settings.slatWaitInterval, 1000));
    const start = Date.now();

    while (Date.now() - start < timeout) {
        const state = await adapter.getForeignStateAsync(settings.slatId as string);
        if (isOutdated() || !state || state.ack) {
            return;
        }
        await adapter.delay(interval);
        if (isOutdated()) {
            return;
        }
    }
    adapter.log.debug(`${settings.shutterName}: the previous slat command was not acknowledged - going on anyway`);
}

/**
 * Sets the slat position after the shutter has reached its level.
 *
 * The caller must not wait for this function: several shutters should still start to drive at the same time.
 * If the shutter gets another command in the meantime, the older one is dropped, so an outdated slat
 * position is never sent.
 *
 * @param adapter adapter instance
 * @param settings settings of the shutter
 * @param shutterHeight target level of the shutter
 * @param logInfo prefix of the log message
 */
export async function setSlatPosition(
    adapter: ioBroker.Adapter,
    settings: ShutterSettings,
    shutterHeight: number,
    logInfo: string,
): Promise<void> {
    const slatId = settings.slatId;
    if ((settings.slatEnabled !== true && settings.slatEnabled !== 'true') || !slatId) {
        return;
    }

    const drive = (latestDrive.get(slatId) ?? 0) + 1;
    latestDrive.set(slatId, drive);
    const isOutdated = (): boolean => latestDrive.get(slatId) !== drive;

    // the action can change while waiting, so the target is determined now
    const slatTarget = getSlatTarget(settings);
    if (slatTarget === null) {
        return;
    }

    try {
        await waitForHeight(adapter, settings, shutterHeight, isOutdated);
        if (!isOutdated()) {
            await waitForSlatAck(adapter, settings, isOutdated);
        }
        if (isOutdated()) {
            adapter.log.debug(`${settings.shutterName}: slat position ${slatTarget}% dropped - there is a newer command`);
            return;
        }
        adapter.log.info(`${logInfo} Set slats: ${settings.shutterName} value: ${slatTarget}%`);
        await adapter.setForeignStateAsync(slatId, slatTarget, false);
    } catch (err) {
        adapter.log.warn(`The slat position for ${settings.shutterName} could not be set: ${err}`);
    }
}
