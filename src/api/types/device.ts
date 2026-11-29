import { Series, SeriesValues, parseSeries } from "./series";
import { isDiagnosticKind, isMainKind, sortSeries } from "../../kinds";

class DeviceState {
    public on: boolean|null;
    /** State of each relay (POWER1..n, null while unknown); null without relays. */
    public relays: (boolean|null)[] | null;
    public last: number;
    public deviceTime: string;
    /** Live series values (series id -> value) of the last telemetry; empty while offline. */
    public values: SeriesValues;

    constructor(decoded: any) {
        this.on = decoded.on;
        this.relays = decoded.relays ?? null;
        this.last = decoded.last;
        this.deviceTime = "";
        this.values = decoded.values ?? {};
    }
}

export type SensorHistory = {
    aggregates: number;
    daily: number;
    oldest: number | null;
};

/** Sensor data retention step: buckets of `step` seconds (0 = raw readings) kept for `keep` seconds (0 = forever). */
export type StorageTier = {
    step: number;
    keep: number;
};

/** What the dashboard shows for a device, by series. */
export type DashboardView = {
    /** Sparkline series; null = auto (the first one reported) unless noChart. */
    chart: number | null;
    noChart: boolean;
    /** Series shown as numbers, in display order; null = every visible reported one. */
    values: number[] | null;
};

/** Tasmota GPIO template, as read from the device. */
export type DeviceTemplate = {
    name: string;
    gpio: number[];
    flag: number;
    base: number;
};

/** What the profile says the UI can offer; template-based values are 0/false/null while it's unknown. */
export type DeviceFeatures = {
    relays: number;
    statusLed: boolean;
    light: "rgb" | "dimmer" | null;
    /** The light is the board's single-pixel WS2812 LED, not a strip: no dashboard toggle, LED menu only. */
    lightIndicator: boolean;
    ir: boolean;
    /** Energy meter: calibration. */
    energy: boolean;
    /** MQ-xxx gas sensor enabled on an analog input: calibration. */
    mq: boolean;
    /** Reports ANALOG values: an MQ gas sensor can be set up. */
    analog: boolean;
    /** Reports the ESP32 internal temperature (SetOption146 1): stored for 24 h and charted. */
    chipTemp: boolean;
};

/** Stored device profile (template, chip, firmware, sensors); refreshed when the device comes online or on demand. */
export type DeviceProfile = {
    template: DeviceTemplate | null;
    chip: string | null;
    firmwareVersion: string | null;
    firmwareBuiltAt: string | null;
    firmwareCore: string | null;
    firmwareSdk: string | null;
    sensors: string[];
    /** Unix time of the last profile change/refresh. */
    profiledAt: number | null;
    features: DeviceFeatures;
};

const emptyProfile: DeviceProfile = {
    template: null,
    chip: null,
    firmwareVersion: null,
    firmwareBuiltAt: null,
    firmwareCore: null,
    firmwareSdk: null,
    sensors: [],
    profiledAt: null,
    features: { relays: 0, statusLed: false, light: null, lightIndicator: false, ir: false, energy: false, chipTemp: false, mq: false, analog: false },
};

export type Platform = 'tasmota' | 'esphome' | 'matter';

const PLATFORMS: Platform[] = ['tasmota', 'esphome', 'matter'];

export default class DeviceEvent {
    public id: number;
    public name: string;
    public topic: string;
    public enabled: boolean;
    /** Firmware: `tasmota` (polled and configured from here), `esphome` (configured in its YAML) or `matter`
     * (an end device behind a Matter bridge, detected from `Available` in its telemetry); only Tasmota takes commands. */
    public platform: Platform;
    /** Matter: the MQTT topic of the bridge (its LWT / STATE, shared by its sensors); null on other platforms. */
    public bridge: string | null;
    public state: DeviceState;
    /** Detected from the profile: energy, co2, t-h, multi, leak, contact, ir, light, switch or other. */
    public sensorType: string;
    /** Has a relay (from the template) and isn't an IR remote. */
    public supportsToggle: boolean;
    public profile: DeviceProfile;
    /** Seconds without telemetry before the device is marked offline; 0 = auto (2×TelePeriod + 30 s). */
    public offlineTimeout: number;
    /** The offline timeout in use, seconds (auto resolved by the backend); raw charts break lines at longer gaps. */
    public effectiveOfflineTimeout: number;
    public sensorHistory?: SensorHistory;
    public storageTiers: StorageTier[];
    public dashboard: DashboardView;
    /** Every sensor series of the device (also hidden ones), in display order. */
    public series: Series[];

    constructor(decoded: any) {
        this.id = decoded.id;
        this.name = decoded.name;
        this.topic = decoded.topic ?? '';
        this.enabled = decoded.enabled ?? true;
        this.platform = PLATFORMS.includes(decoded.platform) ? decoded.platform : 'tasmota';
        this.bridge = decoded.bridge ?? null;
        this.state = new DeviceState(decoded.state)
        this.sensorType = decoded.sensorType;
        this.supportsToggle = decoded.supportsToggle;
        this.profile = decoded.profile ?? emptyProfile;
        this.offlineTimeout = decoded.offlineTimeout ?? 0;
        this.effectiveOfflineTimeout = decoded.effectiveOfflineTimeout ?? 0;
        this.sensorHistory = decoded.sensorHistory ?? undefined;
        this.storageTiers = decoded.storageTiers ?? [{ step: 300, keep: 0 }];
        const view = decoded.dashboardSeries;
        this.dashboard = { chart: view?.chart ?? null, noChart: view?.noChart ?? false, values: view?.values ?? null };
        this.series = sortSeries(parseSeries(decoded.series));
    }

    /** A copy (for React state updates). */
    public clone(): DeviceEvent {
        return Object.assign(Object.create(Object.getPrototypeOf(this)), this) as DeviceEvent;
    }

    public seriesById(id: number): Series | undefined {
        return this.series.find(s => s.id === id);
    }

    public visibleSeries(): Series[] {
        return this.series.filter(s => !s.hidden);
    }

    /** The live value of the first (preferred) series of the kind that has one; null if none. */
    public kindValue(kind: string): number | null {
        for (const s of this.series) {
            if (s.kind === kind && this.state.values[s.id] != null) return this.state.values[s.id];
        }
        return null;
    }

    public hasKind(kind: string): boolean {
        return this.series.some(s => s.kind === kind);
    }

    public isEnergySensor(): boolean {
        return this.sensorType === 'energy';
    }

    public isCo2Sensor(): boolean {
        return this.sensorType === 'co2';
    }

    public isThSensor(): boolean {
        return this.sensorType === 't-h';
    }

    public isMultiSensor(): boolean {
        return this.sensorType === 'multi';
    }

    /** Water leak sensor (e.g. IKEA KLIPPBOK behind a Matter bridge). */
    public isLeakSensor(): boolean {
        return this.sensorType === 'leak';
    }

    /** Door/window contact sensor (Matter): `contact` series, 1 = closed. */
    public isContactSensor(): boolean {
        return this.sensorType === 'contact';
    }

    /** A sensor behind a Matter bridge: only Identify can be sent to it. */
    public isMatter(): boolean {
        return this.platform === 'matter';
    }

    /** Takes Tasmota commands (control, LED, timers, rules, profile refresh, firmware upgrade). */
    public isTasmota(): boolean {
        return this.platform === 'tasmota';
    }

    public isIrRemote(): boolean {
        return this.sensorType === 'ir';
    }

    /** Light controller (WS2812 / PWM in the template, no sensors); on/off via supportsToggle. */
    public isLight(): boolean {
        return this.sensorType === 'light';
    }

    /** Several relays (e.g. a power strip): one switch per relay. */
    public isMultiRelay(): boolean {
        return (this.state.relays?.length ?? 0) > 1;
    }

    /** Has a dimmable / RGB light (any type, e.g. a plug with a light too): dimmer and colour commands. */
    public hasLight(): boolean {
        return this.profile.features.light !== null;
    }

    /** Energy, CO₂, T-H, multi, leak or contact: has stored sensor data (not IR remotes or unrecognised devices). */
    public hasSensorData(): boolean {
        return this.isEnergySensor() || this.isCo2Sensor() || this.isThSensor() || this.isMultiSensor() || this.isLeakSensor() || this.isContactSensor();
    }

    /** Has sensor data to show: a sensor type, or (any device but an IR remote) a series besides the device health ones. */
    public hasSeriesData(): boolean {
        return this.hasSensorData() || (!this.isIrRemote() && this.series.some(s => !isDiagnosticKind(s.kind)));
    }

    /** Device health series (chip temperature, heap, Wi-Fi, …), for the health charts. */
    public healthSeries(): Series[] {
        return this.series.filter(s => isDiagnosticKind(s.kind) && !s.liveOnly);
    }

    /** Main series (not raw / chip temperature) that are visible. */
    public mainSeries(): Series[] {
        return this.series.filter(s => !s.hidden && isMainKind(s.kind));
    }
}
