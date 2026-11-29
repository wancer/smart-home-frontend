import DeviceEvent, { DashboardView, Platform, StorageTier } from "./types/device";
import Login from "./types/login";
import { CredentialResponse } from '@react-oauth/google';
import SensorDailyEvent from "./types/sensor-daily";
import { Series, SeriesChart, parseSeriesChart } from "./types/series";
import Config from "./types/config";
import Timer from "./types/timer";
import Rule from "./types/rule";
import { IrGroup, IrReceivedCode, IrRule, IrRuleInput, IrSignal, IrSignalInput } from "./types/ir";
import { DeviceNotifications, NotificationRule, NotificationRuleInput, parseDeviceNotifications, parseNotificationRule } from "./types/notification";
import { MqCalibrationMode, MqConfig, MqSettings } from "./types/mq";
import { authSession } from "./auth";

const API_URL = import.meta.env.VITE_API_URL;

export class HttpError extends Error {
    public status: number;
    /** Plain-text body of the error response, when the backend sent one. */
    public detail: string;

    constructor(status: number, detail: string = '') {
        super(`Response status: ${status}`);
        this.status = status;
        this.detail = detail;
    }
}

/**
 * Returned once the session has ended (401, expiry, logout). The request is
 * cancelled rather than rejected: the authorized UI is about to unmount, and a
 * rejection would only make callers flash "request failed" errors or alerts.
 */
function cancelled(): Promise<never> {
    return new Promise<never>(() => {});
}

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

export default class HttpApi {

    /** Current JWT, or "" when signed out. Used for the WebSocket URL. */
    public get token(): string {
        return authSession.getToken() ?? '';
    }

    /**
     * The single path for authenticated /api/* calls: attaches the Bearer token,
     * ends the session on 401, throws HttpError on any other non-2xx status
     * (except `okStatuses`), and leaves the token alone on 4xx/5xx/network errors.
     */
    private async call<T>(
        method: Method,
        path: string,
        body: unknown,
        parse: (r: Response) => Promise<T>,
        okStatuses: number[] = [],
    ): Promise<T> {
        const token = authSession.getToken(); // also ends the session if exp has passed
        if (token === null) return cancelled();
        const signal = authSession.signal; // tied to the session this request belongs to

        const headers: Record<string, string> = { 'Authorization': 'Bearer ' + token };
        if (body !== undefined) {
            headers['Accept'] = 'application/json';
            headers['Content-Type'] = 'application/json';
        }

        try {
            const response = await fetch(API_URL + path, {
                method,
                headers,
                body: body === undefined ? undefined : JSON.stringify(body),
                signal,
            });
            if (response.status === 401) {
                // end() is idempotent, and a 401 from an older session must not end a newer one.
                if (!signal.aborted) authSession.end('expired');
                return cancelled();
            }
            if (!response.ok && !okStatuses.includes(response.status)) {
                throw new HttpError(response.status, await response.text().catch(() => ''));
            }
            return await parse(response);
        } catch (e) {
            if (signal.aborted) return cancelled();
            throw e;
        }
    }

    private get<T>(path: string): Promise<T> {
        return this.call('GET', path, undefined, r => r.json());
    }

    private sendJson<T>(method: Method, path: string, body: unknown): Promise<T> {
        return this.call(method, path, body, r => r.json());
    }

    private send(method: Method, path: string, body?: unknown): Promise<void> {
        return this.call(method, path, body, async () => {});
    }

    /**
     * Unauthenticated, and deliberately outside call(): a 401/403 here is a final
     * answer (403 = account not allowed), so it is thrown, never treated as expiry.
     */
    public async login(google: CredentialResponse): Promise<Login> {
        const response = await fetch(API_URL + '/api/auth/login', {
            method: 'POST',
            headers: {
                'Accept': 'application/json',
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(google),
        });
        if (!response.ok) {
            throw new HttpError(response.status, await response.text().catch(() => ''));
        }
        return new Login(await response.json());
    }

    /** Recent values of the devices' series (dashboard sparklines): device id -> chart. */
    public async sensorsMulti(deviceIds: number[]): Promise<Record<number, SeriesChart>> {
        try {
            const qs = deviceIds.map(id => `ids=${id}`).join('&');
            const data = await this.get<Record<string, unknown>>(`/api/sensors?${qs}`);
            const result: Record<number, SeriesChart> = {};
            for (const [key, value] of Object.entries(data)) result[Number(key)] = parseSeriesChart(value);
            return result;
        } catch (e) {
            console.error((e as Error).message);
            return {};
        }
    }

    public sensorsDaily(deviceId: number, from?: string, till?: string): Promise<SensorDailyEvent[]> {
        const params = new URLSearchParams();
        if (from) params.set('from', from);
        if (till) params.set('till', till);
        const qs = params.toString() ? '?' + params.toString() : '';
        return this.get(`/api/devices/${deviceId}/sensors/daily${qs}`);
    }

    /**
     * A device's series over `duration` (Go duration, e.g. "86400s") in `scale` steps ("300s", or
     * "raw"), ending at `till` (unix s; default now). `seriesIds` limits the series (default all).
     */
    public async seriesChart(deviceId: number, duration: string, scale: string, till?: number, seriesIds?: number[]): Promise<SeriesChart> {
        const params = new URLSearchParams({ series: seriesIds ? seriesIds.join(',') : 'all' });
        if (till !== undefined) params.set('till', String(till));
        return parseSeriesChart(await this.get(`/api/devices/${deviceId}/sensors/${duration}/${scale}?${params}`));
    }

    public async devices(): Promise<DeviceEvent[]> {
        // Backend returns a map keyed by device id; the app indexes it like an array.
        const raw = await this.get<Record<string, unknown>>('/api/devices');
        const parsed: Record<string, DeviceEvent> = {};
        for (const key of Object.keys(raw)) parsed[key] = new DeviceEvent(raw[key]);
        return parsed as unknown as DeviceEvent[];
    }

    public async device(deviceId: number): Promise<DeviceEvent> {
        return new DeviceEvent(await this.get(`/api/devices/${deviceId}`));
    }

    /** Sets a series' label (null/"" = derived) and hidden flag. */
    public updateSeries(deviceId: number, seriesId: number, data: { label: string | null; hidden: boolean }): Promise<Series> {
        return this.sendJson('PUT', `/api/devices/${deviceId}/series/${seriesId}`, data);
    }

    public async createDevice(data: { name: string; topic: string; enabled: boolean; platform: Platform; bridge: string; offlineTimeout: number; storageTiers?: StorageTier[] }): Promise<DeviceEvent> {
        return new DeviceEvent(await this.sendJson('POST', '/api/devices', data));
    }

    public async updateDevice(deviceId: number, data: { name: string; topic: string; enabled: boolean; platform: Platform; bridge: string; offlineTimeout: number; storageTiers?: StorageTier[] }): Promise<DeviceEvent> {
        return new DeviceEvent(await this.sendJson('PUT', `/api/devices/${deviceId}`, data));
    }

    /** Sets what the dashboard shows for the device. */
    public async updateDashboard(deviceId: number, view: DashboardView): Promise<DeviceEvent> {
        return new DeviceEvent(await this.sendJson('PUT', `/api/devices/${deviceId}/dashboard`, view));
    }

    /** Re-reads template, chip/firmware and sensors from the device and re-detects its type. null if the device is offline (409). */
    public async refreshProfile(deviceId: number): Promise<DeviceEvent | null> {
        const raw = await this.call('POST', `/api/devices/${deviceId}/profile/refresh`, undefined,
            async r => r.status === 409 ? null : r.json(), [409]);
        return raw ? new DeviceEvent(raw) : null;
    }

    public deleteDevice(deviceId: number): Promise<void> {
        return this.send('DELETE', `/api/devices/${deviceId}`);
    }

    public getConfig(deviceId: number): Promise<Config> {
        return this.get(`/api/devices/${deviceId}/control`);
    }

    public async getTimers(deviceId: number): Promise<Timer[]> {
        const parsed = await this.get<unknown[]>(`/api/devices/${deviceId}/timers`);
        return parsed.map(t => new Timer(t));
    }

    public setTimer(deviceId: number, n: number, timer: Timer): Promise<void> {
        return this.send('POST', `/api/devices/${deviceId}/timers/${n}`, {
            enable: timer.enable,
            mode: timer.mode,
            time: timer.time,
            window: timer.window,
            days: timer.days,
            repeat: timer.repeat,
            output: timer.output,
            action: timer.action,
        });
    }

    public getLed(deviceId: number): Promise<{
        ledState: number | null;
        ledPower: boolean | null;
        ledPwmMode: boolean | null;
        ledPwmOn: number | null;
        ledPwmOff: number | null;
        /** has a status LED (Led/LedLink GPIO); true when the template couldn't be read */
        statusLed: boolean;
        /** "rgb" (WS2812 or 3+ PWM channels), "dimmer" (1-2 PWM channels) or null */
        light: "rgb" | "dimmer" | null;
        /** the light is the board's single-pixel WS2812 LED, not a strip */
        indicator: boolean;
        lightPower: boolean | null;
        /** 0..100 */
        dimmer: number | null;
        /** "#rrggbb" at full brightness */
        color: string | null;
    }> {
        return this.get(`/api/devices/${deviceId}/led`);
    }

    public getTiming(deviceId: number): Promise<{
        telePeriod: number | null;
        timezone: string | null;
        uptimeSec: number | null;
        offlineTimeout: number;
    }> {
        return this.get(`/api/devices/${deviceId}/timing`);
    }

    public getHardware(deviceId: number): Promise<DeviceDiagnostics & {
        hardware: string | null;
        chipTemperature: number | null;
        loadAvg: number | null;
        firmware: {
            version: string | null;
            buildAt: string | null;
            core: string | null;
            sdk: string | null;
            latestVersion: string | null;
            updateAvailable: boolean;
        };
    }> {
        return this.get(`/api/devices/${deviceId}/hardware`);
    }

    /** Resolves with the HTTP status (200 or 409); throws on other errors. */
    /** MQ gas sensor setup, live reading and calibration (asks the device for fresh telemetry first). */
    public getMq(deviceId: number): Promise<MqConfig> {
        return this.get(`/api/devices/${deviceId}/mq`);
    }

    /** Saves the hardware settings (keeps the calibration). Throws HttpError 400 with the reason. */
    public setMq(deviceId: number, settings: MqSettings): Promise<MqConfig> {
        return this.sendJson('PUT', `/api/devices/${deviceId}/mq`, settings);
    }

    /** Sets R0 in the backend. Throws HttpError: 400 not enabled, 409 no recent reading. */
    public calibrateMq(deviceId: number, mode: MqCalibrationMode, value: number = 0): Promise<MqConfig> {
        return this.sendJson('POST', `/api/devices/${deviceId}/mq/calibrate`, { mode, value });
    }

    /**
     * Makes a Matter sensor identify itself for `seconds` (0 stops) and waits for the bridge's answer:
     * Done, Failed, Error, Busy, Unknown or Timeout (can take 16 s or more: the sensor sleeps).
     */
    public identify(deviceId: number, seconds: number): Promise<string> {
        return this.call('POST', `/api/devices/${deviceId}/identify`, { seconds },
            async r => { try { return (await r.json()).result ?? 'Error'; } catch { return 'Error'; } },
            [400, 409, 502, 504]);
    }

    public upgradeFirmware(deviceId: number): Promise<number> {
        return this.call('POST', `/api/devices/${deviceId}/firmware/upgrade`, undefined, async r => r.status, [409]);
    }

    public async getRules(deviceId: number): Promise<Rule[]> {
        const parsed = await this.get<unknown[]>(`/api/devices/${deviceId}/rules`);
        return parsed.map(r => new Rule(r));
    }

    public setRule(deviceId: number, n: number, rule: Rule): Promise<void> {
        return this.send('POST', `/api/devices/${deviceId}/rules/${n}`, {
            rules: rule.rules,
            state: rule.state,
            once: rule.once,
        });
    }

    public wipeSensorData(deviceId: number): Promise<void> {
        return this.send('DELETE', `/api/devices/${deviceId}/sensors`);
    }

    /** `relay`: the POWER<n> output "on-off" switches on a multi-relay device (default POWER). */
    public control(deviceId: number, parameter: string, value: string, relay?: number): Promise<void> {
        return this.send('POST', `/api/devices/${deviceId}/control`, { "deviceId": deviceId, "parameter": parameter, "value": value, ...(relay ? { relay } : {}) });
    }

    public irSignals(deviceId: number): Promise<IrGroup[]> {
        return this.get(`/api/devices/${deviceId}/ir`);
    }

    public createIrSignal(deviceId: number, data: IrSignalInput): Promise<IrSignal> {
        return this.sendJson('POST', `/api/devices/${deviceId}/ir`, data);
    }

    public updateIrSignal(deviceId: number, signalId: number, data: IrSignalInput): Promise<IrSignal> {
        return this.sendJson('PUT', `/api/devices/${deviceId}/ir/${signalId}`, data);
    }

    public deleteIrSignal(deviceId: number, signalId: number): Promise<void> {
        return this.send('DELETE', `/api/devices/${deviceId}/ir/${signalId}`);
    }

    public sendIrSignal(deviceId: number, signalId: number): Promise<void> {
        return this.send('POST', `/api/devices/${deviceId}/ir/${signalId}/send`);
    }

    public irRules(deviceId: number): Promise<IrRule[]> {
        return this.get(`/api/devices/${deviceId}/ir/rules`);
    }

    public createIrRule(deviceId: number, data: IrRuleInput): Promise<IrRule> {
        return this.sendJson('POST', `/api/devices/${deviceId}/ir/rules`, data);
    }

    public updateIrRule(deviceId: number, ruleId: number, data: IrRuleInput): Promise<IrRule> {
        return this.sendJson('PUT', `/api/devices/${deviceId}/ir/rules/${ruleId}`, data);
    }

    public deleteIrRule(deviceId: number, ruleId: number): Promise<void> {
        return this.send('DELETE', `/api/devices/${deviceId}/ir/rules/${ruleId}`);
    }

    public irReceived(deviceId: number): Promise<IrReceivedCode[]> {
        return this.get(`/api/devices/${deviceId}/ir/received`);
    }

    public async notifications(deviceId: number): Promise<DeviceNotifications> {
        return parseDeviceNotifications(await this.get<Parameters<typeof parseDeviceNotifications>[0]>(`/api/devices/${deviceId}/notifications`));
    }

    public async createNotification(deviceId: number, data: NotificationRuleInput): Promise<NotificationRule> {
        return parseNotificationRule(await this.sendJson<Parameters<typeof parseNotificationRule>[0]>('POST', `/api/devices/${deviceId}/notifications`, data));
    }

    public async updateNotification(deviceId: number, ruleId: number, data: NotificationRuleInput): Promise<NotificationRule> {
        return parseNotificationRule(await this.sendJson<Parameters<typeof parseNotificationRule>[0]>('PUT', `/api/devices/${deviceId}/notifications/${ruleId}`, data));
    }

    public deleteNotification(deviceId: number, ruleId: number): Promise<void> {
        return this.send('DELETE', `/api/devices/${deviceId}/notifications/${ruleId}`);
    }
}

/** What GET /hardware reports about the device's health (tele/STATE, STATUS1, STATUS4); null = not reported. */
export type DeviceDiagnostics = {
    /** Why the device last booted, e.g. "Software Watchdog", "Exception", "Power On". */
    restartReason: string | null;
    /** Free heap, kB. */
    heap: number | null;
    /** MQTT (re)connections since boot. */
    mqttCount: number | null;
    /** kB used by Berry (ESP32). */
    berryHeap: number | null;
    wifi: {
        ap: number | null;
        ssid: string | null;
        bssid: string | null;
        channel: number | null;
        mode: string | null;
        /** Signal quality, %. */
        rssi: number | null;
        /** dBm. */
        signal: number | null;
        /** Wi-Fi (re)connections since boot. */
        linkCount: number | null;
        /** Total time without Wi-Fi since boot, Tasmota "1T02:03:04". */
        downtime: string | null;
    } | null;
    /** STATUS4 (Tasmota only), kB. */
    memory: {
        programSize: number | null;
        /** Free program space: room for an OTA image. */
        free: number | null;
        heap: number | null;
        /** ESP32: the lowest free stack since boot. */
        stackLowMark: number | null;
        psrMax: number | null;
        psrFree: number | null;
        programFlashSize: number | null;
        flashSize: number | null;
        flashChipId: string | null;
        /** MHz. */
        flashFrequency: number | null;
    } | null;
};
