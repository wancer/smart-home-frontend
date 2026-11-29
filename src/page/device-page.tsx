import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { Alert, Button, ButtonGroup, Col, Form, Modal, Table } from "react-bootstrap";
import DeviceConfigPanel from "../element/device-config-panel.tsx";
import { Line } from "react-chartjs-2";

import DeviceEvent from "../api/types/device.ts";
import { CHART_COLORS, ChartColor, indexTooltip, lineChartBase, timeAxis } from "../chart-setup.ts";
import HttpApi from "../api/http.ts";
import { Series, SeriesChart, SeriesPoint } from "../api/types/series.ts";
import { CHART_GROUPS, HEALTH_CHART_GROUPS, formatValue, isAlarm, kindInfo, kindName, seriesLabel, sortSeries, unitLabel } from "../kinds.ts";
import { SensorEvent } from "../api/types/ws-event.ts";
import PowerIcon from "../element/power-icon.tsx";
import IrPanel from "../element/ir-panel.tsx";
import { formatDuration } from "../format.ts";
import { ChartPeriod, chartLabels, chartPeriods, defaultPeriodIndex, pageEnd, pageLabel } from "../chart-periods.ts";

type DevicePageProperties = {
  api: HttpApi;
  devices: DeviceEvent[];
  latestSensorEvent: SensorEvent | null;
  onDeviceChange: (device: DeviceEvent) => void;
};

/**
 * The loaded chart: the step actually used (0 = raw readings), the x positions (every step
 * of the range, or every reading time when raw) and per series its points by time.
 */
type ChartData = {
  step: number;
  times: number[];
  bySeries: Record<number, Record<number, SeriesPoint>>;
};

function toChartData(chart: SeriesChart): ChartData {
  const bySeries: ChartData["bySeries"] = {};
  const seen = new Set<number>();
  for (const [id, points] of Object.entries(chart.series)) {
    const byTime: Record<number, SeriesPoint> = {};
    for (const p of points) {
      byTime[p.time] = p;
      seen.add(p.time);
    }
    bySeries[Number(id)] = byTime;
  }
  let times: number[];
  if (chart.step > 0) {
    times = [];
    for (let t = chart.from; t < chart.to; t += chart.step) times.push(t);
  } else {
    times = [...seen].sort((a, b) => a - b);
  }
  return { step: chart.step, times, bySeries };
}

function mergePoint(prev: SeriesPoint | undefined, time: number, v: number): SeriesPoint {
  if (!prev) return { time, avg: v, min: v, max: v, count: 1 };
  const count = prev.count + 1;
  return { time, avg: (prev.avg * prev.count + v) / count, min: Math.min(prev.min, v), max: Math.max(prev.max, v), count };
}

// addLive folds a live reading into the chart: into the last step if it's in it, otherwise as
// new steps up to the reading's one (raw: every reading is a point). Points older than
// windowSeconds are dropped, so the chart slides with time.
function addLive(data: ChartData, e: SensorEvent, windowSeconds: number): ChartData {
  const bucket = data.step === 0 ? e.time : Math.floor(e.time / data.step) * data.step;
  const last = data.times.at(-1);
  if (last !== undefined && bucket < last) return data;

  let times = data.times;
  if (last === undefined || bucket > last) {
    const added: number[] = [];
    if (data.step > 0 && last !== undefined) {
      for (let t = last + data.step; t <= bucket; t += data.step) added.push(t);
    } else {
      added.push(bucket);
    }
    times = [...data.times, ...added].filter(t => t > bucket - windowSeconds);
  }

  const bySeries = { ...data.bySeries };
  for (const [key, v] of Object.entries(e.values)) {
    const id = Number(key);
    const points = { ...(bySeries[id] ?? {}) };
    points[bucket] = mergePoint(points[bucket], bucket, v);
    bySeries[id] = points;
  }
  return { ...data, times, bySeries };
}

// withGaps marks outages in raw data, which has no empty steps: an empty x position is
// inserted where two readings are further apart than the device's offline timeout (the same
// rule that marks it offline), so lines break there and the online chart drops to offline.
// Without a known timeout nothing is split.
function withGaps(times: number[], offlineTimeout: number): number[] {
  if (offlineTimeout <= 0 || times.length < 2) return times;
  const result = [times[0]];
  for (let i = 1; i < times.length; i++) {
    if (times[i] - times[i - 1] > offlineTimeout) result.push(times[i - 1] + offlineTimeout);
    result.push(times[i]);
  }
  return result;
}

function hasData(data: ChartData | undefined, id: number): boolean {
  const points = data?.bySeries[id];
  return points !== undefined && data!.times.some(t => points[t] !== undefined);
}

// bandDatasets draws the min-max range as a filled band (max fills down to min). They must
// come right after each other; legend items for them are hidden by hideBandLegend.
function bandDatasets(label: string, color: ChartColor, min: (number | null)[], max: (number | null)[], yAxisID = "y") {
  const common = {
    borderColor: "transparent",
    backgroundColor: color.background,
    pointRadius: 0,
    tension: 0.3,
    yAxisID,
  };
  return [
    { ...common, label: `${label} max`, data: max, fill: "+1" as const },
    { ...common, label: `${label} min`, data: min, fill: false },
  ];
}

const hideBandLegend = {
  labels: {
    filter: (item: { text: string }) => !item.text.endsWith(" max") && !item.text.endsWith(" min"),
  },
};

type ChartMode = "sensor" | "online";

function ButtonSelector<T extends string>({ options, labels, current, onChange }: { options: T[]; labels?: string[]; current: T; onChange: (v: T) => void }) {
  return (
    <div className="btn-group mb-3">
      {options.map((o, i) => (
        <button
          key={o}
          className={`btn btn-sm ${current === o ? "btn-primary" : "btn-outline-primary"}`}
          onClick={() => onChange(o)}
        >
          {labels?.[i] ?? o}
        </button>
      ))}
    </div>
  );
}

export function DevicePage({ api, devices, latestSensorEvent, onDeviceChange }: DevicePageProperties) {
  const { t } = useTranslation();
  const { idStr } = useParams();
  const deviceId = typeof idStr === "undefined" ? 0 : +idStr;

  const device = devices[deviceId];

  const periods = chartPeriods(device);
  const [periodIndex, setPeriodIndex] = useState(() => defaultPeriodIndex(periods));
  const period = periods[Math.min(periodIndex, periods.length - 1)];
  // offset counts pages back from now: 0 is the live page, 1 the previous whole hour/day/…
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<ChartData | undefined>(undefined);
  const [chartGroupId, setChartGroupId] = useState<string | null>(null);
  const [chartMode, setChartMode] = useState<ChartMode>("sensor");
  const [healthOpen, setHealthOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const loadId = useRef(0);

  // loadData fetches the chart (every series); a slower earlier request can't overwrite it.
  function loadData(p: ChartPeriod, pageOffset: number) {
    const id = ++loadId.current;
    setData(undefined);
    const scale = p.step === 0 ? "raw" : `${p.step}s`;
    api.seriesChart(deviceId, `${p.window}s`, scale, pageEnd(p.window, pageOffset)).then(loaded => {
      if (id === loadId.current) setData(toChartData(loaded));
    });
  }

  useEffect(() => {
    const index = defaultPeriodIndex(periods);
    setPeriodIndex(index);
    setOffset(0);
    setChartGroupId(null);
    setChartMode("sensor");
    setHealthOpen(false);
    setSettingsOpen(false);

    if (device.hasSeriesData()) {
      loadData(periods[index], 0);
    } else {
      setData(undefined);
    }
  }, [deviceId]);

  useEffect(() => {
    if (!latestSensorEvent || latestSensorEvent.deviceId !== deviceId || offset !== 0) return;
    const e = latestSensorEvent;
    setData(prev => prev ? addLive(prev, e, period.window) : prev);
  }, [latestSensorEvent]);

  function changePeriod(index: number) {
    if (index === periodIndex) return;
    setPeriodIndex(index);
    setOffset(0);
    loadData(periods[index], 0);
  }

  function changeOffset(newOffset: number) {
    setOffset(newOffset);
    loadData(period, newOffset);
  }

  const oldest = device.sensorHistory?.oldest;
  const prevEnd = pageEnd(period.window, offset + 1)!;
  const currentEnd = pageEnd(period.window, offset);
  const periodControls = (
    <>
      <ButtonSelector
        options={periods.map((_, i) => String(i))}
        labels={periods.map(p => formatDuration(t, p.window))}
        current={String(Math.min(periodIndex, periods.length - 1))}
        onChange={(v) => changePeriod(+v)}
      />
      <ButtonGroup size="sm" className="mb-3">
        <Button variant="outline-secondary" onClick={() => changeOffset(offset + 1)} disabled={oldest != null && prevEnd <= oldest} aria-label={t("devicePage.earlier")}>
          <i className="fa fa-chevron-left" />
        </Button>
        <Button variant="outline-secondary" disabled className="text-nowrap">
          {currentEnd === undefined ? t("devicePage.latest") : pageLabel(period.window, currentEnd)}
        </Button>
        <Button variant="outline-secondary" onClick={() => changeOffset(offset - 1)} disabled={offset === 0} aria-label={t("devicePage.later")}>
          <i className="fa fa-chevron-right" />
        </Button>
      </ButtonGroup>
    </>
  );

  const times = data === undefined ? undefined : data.step === 0 ? withGaps(data.times, device.effectiveOfflineTimeout) : data.times;
  const visible = device.visibleSeries();
  // Chart tabs for what the device reports (now or in the loaded range), not what its type implies.
  const groupSeries = (kinds: string[]) => visible.filter(s =>
    kinds.includes(s.kind) && !s.liveOnly && (device.state.values[s.id] != null || hasData(data, s.id)));
  const chartGroups = CHART_GROUPS.filter(g => groupSeries(g.kinds).length > 0);
  const chartGroup = chartGroups.find(g => g.id === chartGroupId) ?? chartGroups[0];
  const rawSeries = visible.filter(s => s.kind === "raw");

  return (
    <>
      <div className="row">
        <h2 className="d-flex align-items-center gap-2">
          <PowerIcon device={device}/>
          {device.name}
          <DeviceConfigPanel
            api={api}
            device={device}
            devices={devices}
            healthChartOpen={healthOpen}
            onToggleHealthChart={() => setHealthOpen(o => !o)}
          />
          {device.series.length > 0 && (
            <Button variant="outline-secondary" size="sm" className="ms-auto" title={t("devicePage.seriesSettings")} onClick={() => setSettingsOpen(true)}>
              <i className="fa fa-sliders" />
            </Button>
          )}
        </h2>
      </div>

      {settingsOpen && <SeriesSettingsModal api={api} device={device} onClose={() => setSettingsOpen(false)} onSaved={onDeviceChange} />}

      { healthOpen && device.healthSeries().length > 0 && <DeviceHealthPanel key={"health-" + device.id} api={api} device={device} latestSensorEvent={latestSensorEvent} /> }

      { device.isIrRemote() && <IrPanel key={"ir-" + device.id} api={api} device={device} devices={devices} /> }

      { device.hasSeriesData() && (
        <>
          <SeriesTiles device={device} />

          <div className="row">
            <div className="d-flex flex-wrap column-gap-2 align-items-center">
              {periodControls}
              {chartMode === "sensor" && chartGroups.length > 1 && chartGroup && (
                <ButtonSelector options={chartGroups.map(g => g.id)} labels={chartGroups.map(g => t(g.labelKey))} current={chartGroup.id} onChange={setChartGroupId} />
              )}
              <ButtonSelector options={["sensor", "online"] as ChartMode[]} labels={[t("devicePage.sensor"), t("devicePage.online")]} current={chartMode} onChange={setChartMode} />
            </div>
            {chartMode === "sensor" && (data === undefined || times === undefined
              ? <ChartSpinner />
              : <ChartSeries data={data} times={times} window={period.window} series={chartGroup ? groupSeries(chartGroup.kinds) : []} all={device.series} />)}
            {chartMode === "online" && (data === undefined || times === undefined ? <ChartSpinner /> : <ChartOnline data={data} times={times} window={period.window} />)}
          </div>

          {rawSeries.length > 0 && <RawSeriesPanel device={device} series={rawSeries} data={data} times={times} window={period.window} />}
        </>
      ) }
    </>
  );
}

// RawSeriesPanel lists the device's raw series (fields of no known kind: ANALOG A1, MQ Rs,
// ENERGY Frequency, …) with their live values; each with history can be charted.
function RawSeriesPanel({ device, series, data, times, window }: { device: DeviceEvent; series: Series[]; data: ChartData | undefined; times: number[] | undefined; window: number }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [charted, setCharted] = useState<number | null>(null);
  const chartedSeries = series.find(s => s.id === charted);
  return (
    <div className="row mt-3">
      <div>
        <Button variant="link" size="sm" className="px-0" onClick={() => setOpen(o => !o)} aria-expanded={open}>
          <i className={"fa fa-chevron-" + (open ? "down" : "right") + " me-1"} />
          {t("devicePage.rawValues")}
        </Button>
      </div>
      {open && (
        <>
          <div style={{ maxWidth: 520 }}>
            <Table size="sm" className="font-monospace align-middle">
              <tbody>
                {series.map(s => {
                  const v = device.state.values[s.id];
                  return (
                    <tr key={s.id}>
                      <td>{seriesLabel(t, s, device.series)}</td>
                      <td className="text-end">{v == null ? "—" : formatValue(s, v)}</td>
                      <td className="text-end">
                        {!s.liveOnly && <Button size="sm" variant={charted === s.id ? "primary" : "outline-secondary"} title={t("devicePage.chartThis")}
                          onClick={() => setCharted(charted === s.id ? null : s.id)}>
                          <i className="fa fa-chart-line" />
                        </Button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          </div>
          {chartedSeries && (data === undefined || times === undefined
            ? <ChartSpinner />
            : <ChartSeries data={data} times={times} window={window} series={[chartedSeries]} all={device.series} />)}
        </>
      )}
    </div>
  );
}

// SeriesTiles shows the live value of every visible main series (not raw / device health).
function SeriesTiles({ device }: { device: DeviceEvent }) {
  const { t } = useTranslation();
  const shown = device.mainSeries().filter(s => device.state.values[s.id] != null);
  if (shown.length === 0) return null;
  return (
    <div className="row">
      <div className="row font-monospace">
        {shown.map(s => (
          <Col xs={4} key={s.id}>
            <h1 className="mb-0">
              <strong className={isAlarm(s, device.state.values[s.id]) ? "text-danger" : undefined}> {formatValue(s, device.state.values[s.id])} {s.unit} </strong>
              {kindInfo(s.kind).tag && <small className="text-muted fs-5">{kindInfo(s.kind).tag}</small>}
            </h1>
            <div className="text-muted small mb-2">{seriesLabel(t, s, device.series)}</div>
          </Col>
        ))}
      </div>
    </div>
  );
}

// SeriesSettingsModal edits every series' label and hidden flag (hidden series are still
// stored, just not shown in tiles, charts and the dashboard).
function SeriesSettingsModal({ api, device, onClose, onSaved }: { api: HttpApi; device: DeviceEvent; onClose: () => void; onSaved: (d: DeviceEvent) => void }) {
  const { t } = useTranslation();
  const [drafts, setDrafts] = useState<Record<number, { label: string; hidden: boolean }>>(() =>
    Object.fromEntries(device.series.map(s => [s.id, { label: s.label ?? "", hidden: s.hidden }])));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const patch = (id: number, p: Partial<{ label: string; hidden: boolean }>) =>
    setDrafts(prev => ({ ...prev, [id]: { ...prev[id], ...p } }));

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      let series = device.series;
      for (const s of device.series) {
        const d = drafts[s.id];
        const label = d.label.trim() === "" ? null : d.label.trim();
        if (label === s.label && d.hidden === s.hidden) continue;
        const updated = await api.updateSeries(device.id, s.id, { label, hidden: d.hidden });
        series = series.map(x => x.id === updated.id ? updated : x);
      }
      const copy = device.clone();
      copy.series = sortSeries(series);
      onSaved(copy);
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  };

  // derived names as placeholders, as they'd be with the drafted hidden flags
  const drafted = device.series.map(s => ({ ...s, label: null, hidden: drafts[s.id].hidden }));
  return (
    <Modal show onHide={onClose} size="lg">
      <Modal.Header closeButton>
        <Modal.Title>{t("devicePage.seriesSettings")}</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <p className="text-muted small">{t("devicePage.seriesSettingsHint")}</p>
        <Table size="sm" className="align-middle">
          <thead>
            <tr>
              <th>{t("devicePage.seriesSensor")}</th>
              <th>{t("devicePage.seriesLabel")}</th>
              <th className="text-center">{t("devicePage.seriesHidden")}</th>
            </tr>
          </thead>
          <tbody>
            {device.series.map((s, i) => (
              <tr key={s.id}>
                <td>
                  <div className="font-monospace small">{s.source}.{s.field}</div>
                  <div className="text-muted small">{kindName(t, s.kind)}{unitLabel(s) && `, ${unitLabel(s)}`}</div>
                </td>
                <td>
                  <Form.Control size="sm" maxLength={64} value={drafts[s.id].label}
                    placeholder={seriesLabel(t, drafted[i], drafted)}
                    onChange={e => patch(s.id, { label: e.target.value })} />
                </td>
                <td className="text-center">
                  <Form.Check type="switch" id={`series-hidden-${s.id}`} aria-label={t("devicePage.seriesHidden")}
                    checked={drafts[s.id].hidden} onChange={e => patch(s.id, { hidden: e.target.checked })} />
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
        {error && <Alert variant="danger" className="mb-0">{error}</Alert>}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="secondary" onClick={onClose}>{t("dashboard.cancel")}</Button>
        <Button variant="primary" onClick={save} disabled={saving}>{saving ? t("dashboard.saving") : t("dashboard.save")}</Button>
      </Modal.Footer>
    </Modal>
  );
}

// The device health chart: the health series (chip temperature included) are kept 24 h.
const HEALTH_PERIOD = { window: 24 * 3600, step: 300 };

/**
 * DeviceHealthPanel charts what the device reports about itself — free heap (a leak shows as a
 * falling line), Wi-Fi signal, Wi-Fi / MQTT reconnections since boot (a step up = a reconnect,
 * a drop to 0 = a reboot), load, chip temperature — for the last 24 h. Mounted while the
 * health toggle in the config button line is on (mount with key={device.id}). The current
 * values, restart reason and memory sizes are in the hardware popup.
 */
function DeviceHealthPanel({ api, device, latestSensorEvent }: { api: HttpApi; device: DeviceEvent; latestSensorEvent: SensorEvent | null }) {
  const { t } = useTranslation();
  const series = device.healthSeries().filter(s => !s.hidden);
  const period = HEALTH_PERIOD;
  const [groupId, setGroupId] = useState<string | null>(null);
  const ids = series.map(s => s.id).join(",");
  // the chart of the current series; another key = still loading
  const requestKey = ids;
  const [loaded, setLoaded] = useState<{ key: string; data: ChartData } | null>(null);
  const data = loaded?.key === requestKey ? loaded.data : undefined;

  useEffect(() => {
    if (ids === "") return;
    let current = true;
    api.seriesChart(device.id, `${period.window}s`, `${period.step}s`, undefined, ids.split(",").map(Number)).then(chart => {
      if (current) setLoaded({ key: requestKey, data: toChartData(chart) });
    });
    return () => { current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey]);

  useEffect(() => {
    if (!latestSensorEvent || latestSensorEvent.deviceId !== device.id) return;
    const e = latestSensorEvent;
    setLoaded(prev => prev ? { ...prev, data: addLive(prev.data, e, period.window) } : prev);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latestSensorEvent]);

  const groupSeries = (kinds: string[]) => series.filter(s =>
    kinds.includes(s.kind) && (device.state.values[s.id] != null || hasData(data, s.id)));
  const groups = HEALTH_CHART_GROUPS.filter(g => groupSeries(g.kinds).length > 0);
  const group = groups.find(g => g.id === groupId) ?? groups[0];

  return (
    <div className="row mb-3">
      <h5 className="text-secondary">
        <i className="fa fa-heart-pulse me-2"></i>{t("devicePage.healthChart")}
      </h5>
      <div className="d-flex flex-wrap column-gap-2 align-items-center">
        {groups.length > 1 && group && (
          <ButtonSelector options={groups.map(g => g.id)} labels={groups.map(g => t(g.labelKey))} current={group.id} onChange={setGroupId} />
        )}
      </div>
      {group?.id === "reconnects" && <div className="text-muted small mb-2">{t("devicePage.reconnectsHint")}</div>}
      {data === undefined
        ? <ChartSpinner />
        : <ChartSeries data={data} times={data.times} window={period.window} series={group ? groupSeries(group.kinds) : []} all={device.series} />}
    </div>
  );
}

function ChartSpinner() {
  return (
    <div className="text-center py-5">
      <div className="spinner-border" role="status">
        <span className="visually-hidden">Loading...</span>
      </div>
    </div>
  );
}

type ChartProperties = { data: ChartData; times: number[]; window: number };

function ChartOnline({ data, times, window }: ChartProperties) {
  const all = Object.values(data.bySeries);
  const chart = {
    labels: chartLabels(times, window),
    datasets: [
      {
        label: "Online",
        borderColor: CHART_COLORS.online.border,
        backgroundColor: CHART_COLORS.online.background,
        fill: true,
        stepped: true,
        pointRadius: 0,
        data: times.map(time => all.some(points => points[time] !== undefined) ? 1 : 0),
      },
    ],
  };
  const options = {
    ...lineChartBase,
    plugins: { tooltip: indexTooltip },
    scales: {
      x: timeAxis,
      y: {
        min: 0,
        max: 1,
        ticks: {
          stepSize: 1,
          callback: (v: string | number) => (v === 1 ? "online" : "offline"),
        },
      },
    },
  };
  return <Line data={chart} options={options} />;
}

// ChartSeries draws series, each as its average with a min-max band, on up to two y axes (one
// per unit, in order; further units share the right one). Several series of one kind get the
// same colour, the later ones dashed. A series with no reading in the range is left out.
function ChartSeries({ data, times, window, series, all }: ChartProperties & { series: Series[]; all: Series[] }) {
  const { t } = useTranslation();
  const shown = series.filter(s => times.some(time => data.bySeries[s.id]?.[time] !== undefined));
  if (shown.length === 0) {
    return <div className="text-center text-muted py-5">{t("devicePage.noData")}</div>;
  }

  const units: string[] = [];
  for (const s of shown) if (!units.includes(unitLabel(s))) units.push(unitLabel(s));
  const axisOf = (s: Series) => units.indexOf(unitLabel(s)) === 0 ? "y" : "y1";
  const seenKinds: Record<string, number> = {};

  const datasets = shown.flatMap(s => {
    const points = data.bySeries[s.id] ?? {};
    const round = (v: number | undefined) => v === undefined ? null : +v.toFixed(s.precision);
    const color: ChartColor = kindInfo(s.kind).color;
    const nth = seenKinds[s.kind] = (seenKinds[s.kind] ?? -1) + 1;
    const label = seriesLabel(t, s, all);
    // A point whose min equals its max (a raw reading, or a bucket with one reading) has no
    // range: drop it from the band so it isn't drawn or listed in the tooltip.
    const flat = times.map(time => { const p = points[time]; return !p || p.min === p.max; });
    const min = times.map((time, j) => flat[j] ? null : round(points[time].min));
    const max = times.map((time, j) => flat[j] ? null : round(points[time].max));
    const hasBand = min.some(v => v != null);
    return [
      {
        label,
        borderColor: color.border,
        backgroundColor: color.background,
        borderDash: nth > 0 ? [6, 4] : undefined,
        fill: false,
        tension: 0.3,
        pointRadius: 0,
        yAxisID: axisOf(s),
        data: times.map(time => round(points[time]?.avg)),
      },
      ...(hasBand ? bandDatasets(label, color, min, max, axisOf(s)) : []),
    ];
  });

  const scales: Record<string, object> = { x: timeAxis };
  units.slice(0, 2).forEach((unit, i) => {
    const kinds = shown.filter(s => unitLabel(s) === unit).map(s => kindInfo(s.kind));
    const same = kinds.every(k => k.kind === kinds[0].kind);
    scales[i === 0 ? "y" : "y1"] = {
      type: "linear" as const,
      position: i === 0 ? "left" as const : "right" as const,
      min: same ? kinds[0].axisMin : undefined,
      max: same ? kinds[0].axisMax : undefined,
      title: { display: unit !== "", text: unit },
      ...(i > 0 ? { grid: { drawOnChartArea: false } } : {}),
    };
  });

  const options = {
    ...lineChartBase,
    plugins: { legend: hideBandLegend, tooltip: indexTooltip },
    scales,
  };

  return <Line data={{ labels: chartLabels(times, window), datasets }} options={options} />;
}
