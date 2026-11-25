/** One sensor series of a device: device × sensor (source) × field. */
export type Series = {
    id: number;
    /** Tasmota sensor object (BH1750, ENERGY, ESP32, ANALOG, …), the computed MQ, or "legacy" (migrated data). */
    source: string;
    field: string;
    /** Physical quantity (see kinds.ts), "raw" for unknown fields. */
    kind: string;
    /** "" = unitless. */
    unit: string;
    /** Decimals shown. */
    precision: number;
    /** User-set name; null = derived (seriesLabel). */
    label: string | null;
    /** Hidden from tiles, charts and the dashboard (still stored). */
    hidden: boolean;
    /** Only the live value is kept (VA, var, power factor, dew point): no history, no charts. */
    liveOnly: boolean;
};

/** One bucket of a series: time is the bucket start (unix s); sum = Wh of power series. */
export type SeriesPoint = {
    time: number;
    avg: number;
    min: number;
    max: number;
    sum?: number;
    count: number;
};

/** A chart by series: points of each series with data in [from, to). step 0 = raw readings. */
export type SeriesChart = {
    step: number;
    from: number;
    to: number;
    series: Record<number, SeriesPoint[]>;
};

/** Live series values: series id -> value. */
export type SeriesValues = Record<number, number>;

export function parseSeries(raw: unknown): Series[] {
    return Array.isArray(raw) ? raw as Series[] : [];
}

export function parseSeriesChart(raw: unknown): SeriesChart {
    const r = (raw ?? {}) as Partial<SeriesChart>;
    return { step: r.step ?? 0, from: r.from ?? 0, to: r.to ?? 0, series: r.series ?? {} };
}
