import { Series, SeriesValues, parseSeries } from "./series";

/** WS `sensor`: the device's live series values of one telemetry message. */
export class SensorEvent {
    public deviceId: number;
    public time: number;
    public deviceTime: string;
    public values: SeriesValues;

    constructor(decoded: any) {
        this.deviceId = decoded.deviceId;
        this.time = decoded.time;
        this.deviceTime = decoded.deviceTime;
        this.values = decoded.values ?? {};
    }
}

/** WS `series`: every series of a device, sent when one is created or its label/hidden flag changes. */
export class SeriesEvent {
    public deviceId: number;
    public series: Series[];

    constructor(decoded: any) {
        this.deviceId = decoded.deviceId;
        this.series = parseSeries(decoded.series);
    }
}

export class StateEvent {
    public deviceId: number;
    public on: boolean|null;
    /** State of each relay (POWER1..n), null without relays. */
    public relays: (boolean|null)[] | null;

    constructor(decoded: any) {
        this.deviceId = decoded.deviceId;
        this.relays = decoded.relays ?? null;
        this.on = decoded.on
    }
}
