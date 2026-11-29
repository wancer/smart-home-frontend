import type { TFunction } from "i18next";
import { CHART_COLORS, ChartColor } from "./chart-setup";
import type { Series } from "./api/types/series";
import i18n from "./i18n";

/**
 * Series kinds: the physical quantity a sensor series measures (mirrors the backend
 * `model.Kinds`). A series is one device × sensor (source, e.g. BH1750, ENERGY) × field; the
 * backend sends its kind, unit and precision with it, this table adds what the UI needs.
 *
 * voltage/current/power are AC energy-meter values (source ENERGY); dc_* come from a DC monitor
 * (INA219, …) and are kept apart (own tiles, own charts). gas_ratio is an MQ-xxx gas sensor:
 * the overall gas level vs. the calibration air (1.0 = baseline), unitless, never CO₂.
 * leak is a water leak sensor's state (1 = leak, 0 = dry), contact a contact sensor's (1 = closed,
 * 0 = open); both are shown as text, not a number.
 * The device health kinds (DIAGNOSTIC_KINDS: chip temperature, and from tele/STATE free heap, Berry
 * heap, load, Wi-Fi signal, Wi-Fi / MQTT reconnections since boot) describe the device itself, not
 * what it measures: not tiles or sensor charts, but the device health charts (kept 24 h).
 * Unknown fields are `raw`: stored and shown as is.
 */
export type KindInfo = {
  kind: string;
  /** Short qualifier shown next to the unit, so DC values can't be mistaken for AC ones. */
  tag?: string;
  color: ChartColor;
  /** Fixed y-axis bounds for charts. */
  axisMin?: number;
  axisMax?: number;
};

const k = (kind: string, color: ChartColor, extra: Partial<KindInfo> = {}): KindInfo => ({ kind, color, ...extra });

/** In display order (tiles, dashboard values, chart lines). */
export const KINDS: KindInfo[] = [
  k("power", CHART_COLORS.power, { axisMin: 0 }),
  k("apparent_power", CHART_COLORS.apparentPower, { axisMin: 0 }),
  k("reactive_power", CHART_COLORS.reactivePower),
  k("power_factor", CHART_COLORS.powerFactor, { axisMin: 0, axisMax: 1 }),
  k("current", CHART_COLORS.current),
  k("voltage", CHART_COLORS.voltage),
  k("temperature", CHART_COLORS.temperature),
  k("humidity", CHART_COLORS.humidity, { axisMin: 0, axisMax: 100 }),
  k("dew_point", CHART_COLORS.dewPoint),
  k("co2", CHART_COLORS.co2, { axisMin: 400 }),
  k("pressure", CHART_COLORS.pressure),
  k("gas_ratio", CHART_COLORS.gasRatio, { axisMin: 0 }),
  k("illuminance", CHART_COLORS.illuminance, { axisMin: 0 }),
  k("color_temp", CHART_COLORS.colorTemp),
  k("color_red", CHART_COLORS.colorRed, { axisMin: 0, axisMax: 100 }),
  k("color_green", CHART_COLORS.colorGreen, { axisMin: 0, axisMax: 100 }),
  k("color_blue", CHART_COLORS.colorBlue, { axisMin: 0, axisMax: 100 }),
  k("color_clear", CHART_COLORS.colorClear, { axisMin: 0, axisMax: 100 }),
  k("leak", CHART_COLORS.leak, { axisMin: 0, axisMax: 1 }),
  k("contact", CHART_COLORS.contact, { axisMin: 0, axisMax: 1 }),
  k("battery", CHART_COLORS.battery, { axisMin: 0, axisMax: 100 }),
  k("battery_voltage", CHART_COLORS.batteryVoltage),
  k("dc_power", CHART_COLORS.dcPower, { tag: "DC", axisMin: 0 }),
  k("dc_current", CHART_COLORS.dcCurrent, { tag: "DC" }),
  k("dc_voltage", CHART_COLORS.dcVoltage, { tag: "DC" }),
  k("dc_bus_voltage", CHART_COLORS.dcBusVoltage, { tag: "DC" }),
  k("dc_shunt_voltage", CHART_COLORS.dcShuntVoltage, { tag: "DC" }),
  k("chip_temperature", CHART_COLORS.chip),
  k("heap", CHART_COLORS.heap, { axisMin: 0 }),
  k("berry_heap", CHART_COLORS.berryHeap, { axisMin: 0 }),
  k("load_avg", CHART_COLORS.loadAvg, { axisMin: 0 }),
  k("wifi_signal", CHART_COLORS.wifiSignal),
  k("wifi_link_count", CHART_COLORS.wifiLinkCount, { axisMin: 0 }),
  k("mqtt_count", CHART_COLORS.mqttCount, { axisMin: 0 }),
  k("raw", CHART_COLORS.raw),
];

const KIND_BY_NAME: Record<string, KindInfo> = Object.fromEntries(KINDS.map(i => [i.kind, i]));

/** The kind's UI info; unknown kinds are shown like `raw`. */
export function kindInfo(kind: string): KindInfo {
  return KIND_BY_NAME[kind] ?? KIND_BY_NAME.raw;
}

function kindOrder(kind: string): number {
  const i = KINDS.findIndex(x => x.kind === kind);
  return i < 0 ? KINDS.length : i;
}

/**
 * Series in display order: by kind, then a real sensor before migrated `legacy` data, then
 * by source and field (so the first series of a kind is the preferred one).
 */
export function sortSeries(series: Series[]): Series[] {
  return [...series].sort((a, b) =>
    kindOrder(a.kind) - kindOrder(b.kind)
    || Number(a.source === "legacy") - Number(b.source === "legacy")
    || a.source.localeCompare(b.source)
    || a.field.localeCompare(b.field));
}

/** Device health kinds (mirrors the backend `model.IsDiagnostic`). */
export const DIAGNOSTIC_KINDS = ["chip_temperature", "heap", "berry_heap", "load_avg", "wifi_signal", "wifi_link_count", "mqtt_count"];

export function isDiagnosticKind(kind: string): boolean {
  return DIAGNOSTIC_KINDS.includes(kind);
}

/** Kinds shown as tiles / dashboard values by default (not raw fields or device health). */
export function isMainKind(kind: string): boolean {
  return kind !== "raw" && !isDiagnosticKind(kind);
}

/** The kind's name ("Temperature", "DC power", …). */
export function kindName(t: TFunction, kind: string): string {
  return t("kinds." + kind, { defaultValue: kind });
}

/**
 * A series' name: its label, else its kind's name (a raw series: source.field), plus the
 * source when another visible series of the device has the same kind ("Illuminance · BH1750").
 */
export function seriesLabel(t: TFunction, s: Series, all: Series[]): string {
  if (s.label) return s.label;
  if (s.kind === "raw") return `${s.source}.${s.field}`;
  const name = kindName(t, s.kind);
  const shared = all.some(o => o.id !== s.id && o.kind === s.kind && !o.hidden);
  return shared ? `${name} · ${s.source}` : name;
}

/** The value rounded to the series' precision; a leak / contact sensor's state as text ("Leak!" / "Dry", "Closed" / "Open"). */
export function formatValue(s: Series, value: number): string {
  if (s.kind === "leak") return i18n.t(value >= 0.5 ? "kinds.leak_wet" : "kinds.leak_dry");
  if (s.kind === "contact") return i18n.t(value >= 0.5 ? "kinds.contact_closed" : "kinds.contact_open");
  return value.toFixed(s.precision);
}

/** The value is an alarm state to highlight (a leak). */
export function isAlarm(s: Series, value: number | null | undefined): boolean {
  return s.kind === "leak" && value != null && value >= 0.5;
}

/** "21.5 °C", "830 ppm", "1.02" (unitless). */
export function formatWithUnit(s: Series, value: number): string {
  const v = formatValue(s, value);
  return s.unit ? `${v} ${s.unit}` : v;
}

/** The unit with its DC tag, for axis titles and inputs ("V DC"). */
export function unitLabel(s: Series): string {
  const tag = kindInfo(s.kind).tag;
  return [s.unit, tag].filter(Boolean).join(" ");
}

// Which series the dashboard sparkline follows by default: the first kind the device reports.
const SPARKLINE_ORDER = [
  "power", "co2", "temperature", "dc_power", "pressure", "gas_ratio", "illuminance", "humidity", "color_temp",
  "dc_current", "dc_voltage", "current", "voltage", "battery",
];

/** The default sparkline series: the first of SPARKLINE_ORDER with a value in `has`. */
export function autoSparklineSeries(series: Series[], has: (id: number) => boolean): Series | null {
  const candidates = sortSeries(series).filter(s => !s.hidden && !s.liveOnly && has(s.id));
  for (const kind of SPARKLINE_ORDER) {
    const s = candidates.find(c => c.kind === kind);
    if (s) return s;
  }
  return null;
}

/**
 * Charts on the device page; each shows the series of its kinds, on up to two axes (by unit).
 * Live-only kinds (apparent/reactive power, power factor, dew point) have no history, so no chart.
 */
export type ChartGroup = { id: string; labelKey: string; kinds: string[] };

export const CHART_GROUPS: ChartGroup[] = [
  { id: "power",    labelKey: "devicePage.chart_power",    kinds: ["power"] },
  { id: "acVI",     labelKey: "devicePage.chart_acVI",     kinds: ["voltage", "current"] },
  { id: "co2",      labelKey: "devicePage.chart_co2",      kinds: ["co2"] },
  { id: "th",       labelKey: "devicePage.chart_th",       kinds: ["temperature", "humidity"] },
  { id: "pressure", labelKey: "devicePage.chart_pressure", kinds: ["pressure"] },
  { id: "gasRatio", labelKey: "devicePage.chart_gasRatio", kinds: ["gas_ratio"] },
  { id: "light",    labelKey: "devicePage.chart_light",    kinds: ["illuminance", "color_temp"] },
  { id: "dcPower",  labelKey: "devicePage.chart_dcPower",  kinds: ["dc_power"] },
  { id: "dcVI",     labelKey: "devicePage.chart_dcVI",     kinds: ["dc_voltage", "dc_current"] },
  { id: "leak",     labelKey: "devicePage.chart_leak",     kinds: ["leak"] },
  { id: "contact",  labelKey: "devicePage.chart_contact",  kinds: ["contact"] },
  { id: "battery",  labelKey: "devicePage.chart_battery",  kinds: ["battery", "battery_voltage"] },
];

/** The device health charts (device page, health panel); same rules as CHART_GROUPS. */
export const HEALTH_CHART_GROUPS: ChartGroup[] = [
  { id: "memory",     labelKey: "devicePage.chart_memory",     kinds: ["heap", "berry_heap"] },
  { id: "wifi",       labelKey: "devicePage.chart_wifi",       kinds: ["wifi_signal"] },
  { id: "reconnects", labelKey: "devicePage.chart_reconnects", kinds: ["wifi_link_count", "mqtt_count"] },
  { id: "load",       labelKey: "devicePage.chart_load",       kinds: ["load_avg"] },
  { id: "chip",       labelKey: "devicePage.chart_chip",       kinds: ["chip_temperature"] },
];
