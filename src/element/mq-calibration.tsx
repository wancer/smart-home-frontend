import { ReactNode, useEffect, useState } from "react";
import { Button, Col, Collapse, Form, Row } from "react-bootstrap";
import { useTranslation } from "react-i18next";
import HttpApi, { HttpError } from "../api/http";
import DeviceEvent from "../api/types/device";
import { MqCalibrationMode, MqConfig, MqSettings } from "../api/types/mq";

type Props = {
  api: HttpApi;
  device: DeviceEvent;
  /** All devices; the ones reporting CO₂ are offered as calibration references. */
  devices: DeviceEvent[];
};

/** R0 above this relative change between calibrations is flagged as drift. */
const DRIFT = 0.2;

function kOhm(ohm: number): string {
  return (ohm / 1000).toFixed(1) + " kΩ";
}

type Msg = { ok: boolean; text: string } | null;

/** Hardware settings form: analog input, load resistor, ADC, divider, supply. */
function SettingsForm({ value, inputs, onChange }: { value: MqSettings; inputs: string[]; onChange: (s: MqSettings) => void }) {
  const { t } = useTranslation();
  const options = inputs.includes(value.input) ? inputs : [value.input, ...inputs];
  const num = (key: keyof MqSettings, label: string, step: string) => (
    <Form.Group as={Row} className="mb-2 align-items-center" controlId={"mq-" + key}>
      <Form.Label column xs="6">{label}</Form.Label>
      <Col xs="6">
        <Form.Control size="sm" type="number" step={step} value={value[key] as number}
          onChange={e => onChange({ ...value, [key]: +e.target.value })}/>
      </Col>
    </Form.Group>
  );
  return (
    <>
      <Form.Group as={Row} className="mb-2 align-items-center" controlId="mq-input">
        <Form.Label column xs="6">{t('configPanel.mq_input')}</Form.Label>
        <Col xs="6">
          <Form.Select size="sm" value={value.input} onChange={e => onChange({ ...value, input: e.target.value })}>
            {options.map(i => <option key={i} value={i}>{i}</option>)}
          </Form.Select>
        </Col>
      </Form.Group>
      {num("loadOhm", t('configPanel.mq_loadOhm'), "1")}
      {num("adcVolts", t('configPanel.mq_adcVolts'), "0.01")}
      {num("adcMax", t('configPanel.mq_adcMax'), "1")}
      {num("divider", t('configPanel.mq_divider'), "0.01")}
      {num("supplyVolts", t('configPanel.mq_supplyVolts'), "0.01")}
      <div className="text-muted small mb-2">{t('configPanel.mq_settingsHint')}</div>
    </>
  );
}

/**
 * MQ-135 (or another MQ-xxx) on a Tasmota analog input: setup, live Rs / Ratio, the last R0
 * change, and calibration (fresh air, against a CO₂ sensor, set / restore R0). Everything is
 * computed and stored by the backend; nothing runs on the device.
 */
export default function MqCalibration({ api, device, devices }: Props) {
  const { t } = useTranslation();
  const [cfg, setCfg] = useState<MqConfig | null>(null);
  const [settings, setSettings] = useState<MqSettings | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  const all = Object.values(devices);
  const references = all.filter(d => d.id !== device.id && d.kindValue("co2") != null);
  const [refId, setRefId] = useState<number | "manual">(references[0]?.id ?? "manual");
  const [ppm, setPpm] = useState<number>(references[0]?.kindValue("co2") ?? 420);
  const [manualR0, setManualR0] = useState<number>(0);

  const apply = (c: MqConfig) => {
    setCfg(c);
    setSettings(c.settings);
    setManualR0(Math.round(c.r0));
  };

  useEffect(() => {
    setLoading(true);
    api.getMq(device.id).then(apply).catch(() => {}).finally(() => setLoading(false));
  }, [device.id]);

  // follow the reference sensor's live reading
  const refCo2 = refId === "manual" ? null : all.find(d => d.id === refId)?.kindValue("co2") ?? null;
  useEffect(() => {
    if (refCo2 != null) setPpm(refCo2);
  }, [refCo2]);

  const errorText = (e: unknown): string => {
    if (e instanceof HttpError) {
      if (e.status === 409) return t('configPanel.mq_noRecent');
      if (e.status === 400 && e.detail) return e.detail;
    }
    return t('configPanel.mq_error');
  };

  const calibrate = async (mode: MqCalibrationMode, value: number, confirmText: string) => {
    if (!window.confirm(confirmText)) return;
    setBusy(true);
    setMsg(null);
    try {
      const updated = await api.calibrateMq(device.id, mode, value);
      apply(updated);
      setMsg({ ok: true, text: t('configPanel.mq_done', { r0: kOhm(updated.r0) }) });
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };

  const save = async (next: MqSettings) => {
    setBusy(true);
    setMsg(null);
    try {
      apply(await api.setMq(device.id, next));
      setMsg({ ok: true, text: t('configPanel.mq_saved') });
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="text-center py-4 text-muted">
        <i className="fa fa-spinner fa-spin me-2"></i>{t('configPanel.loading')}
      </div>
    );
  }
  if (cfg === null || settings === null) {
    return <div className="text-danger">{t('configPanel.mq_error')}</div>;
  }

  const status = (
    <>
      {busy && <div className="text-muted"><i className="fa fa-spinner fa-spin me-2"></i>{t('configPanel.loading')}</div>}
      {msg && <div className={msg.ok ? "text-success" : "text-danger"}>{msg.text}</div>}
    </>
  );

  // not set up yet: offer it
  if (!cfg.settings.enabled) {
    return (
      <>
        <h6>{t('configPanel.mq_heading')}</h6>
        <div className="text-muted small mb-3">{t('configPanel.mq_setupHint')}</div>
        <SettingsForm value={settings} inputs={cfg.inputs} onChange={setSettings}/>
        <Button variant="primary" size="sm" disabled={busy} onClick={() => save({ ...settings, enabled: true })}>
          <i className="fa fa-check me-2"></i>{t('configPanel.mq_enable')}
        </Button>
        <div className="mt-2">{status}</div>
      </>
    );
  }

  const calibrated = cfg.r0 > 0;
  const change = cfg.prevR0 != null && cfg.prevR0 > 0 ? (cfg.r0 - cfg.prevR0) / cfg.prevR0 : null;
  const pct = change != null ? (change > 0 ? "+" : "") + (change * 100).toFixed(1) + "%" : "";
  const row = (label: string, content: ReactNode) => (
    <Form.Group as={Row} className="mb-2">
      <Form.Label column xs="4">{label}</Form.Label>
      <Col xs="8" className="d-flex align-items-center">{content}</Col>
    </Form.Group>
  );
  const noReading = <span className="text-muted">{t('configPanel.mq_noReading')}</span>;

  return (
    <>
      <h6>{t('configPanel.mq_heading')} <small className="text-muted">({cfg.settings.input})</small></h6>
      {row(t('configPanel.mq_ratio'), cfg.ratio != null ? <strong>{cfg.ratio.toFixed(2)}</strong>
        : calibrated ? noReading : <span className="text-muted">{t('configPanel.mq_notCalibrated')}</span>)}
      {row(t('configPanel.mq_rs'), cfg.rsAvg != null ? kOhm(cfg.rsAvg) : noReading)}
      {row(t('configPanel.mq_r0'), calibrated ? kOhm(cfg.r0) : <span className="text-muted">{t('configPanel.mq_notCalibrated')}</span>)}
      {cfg.prevR0 != null && row(t('configPanel.mq_prev'),
        <span className={change != null && Math.abs(change) > DRIFT ? "text-warning" : undefined}>
          {t('configPanel.mq_change', {
            from: kOhm(cfg.prevR0),
            to: kOhm(cfg.r0),
            pct,
            date: cfg.changedAt != null ? new Date(cfg.changedAt * 1000).toLocaleString() : "",
          })}
        </span>)}
      {change != null && Math.abs(change) > DRIFT && (
        <div className="text-warning small mb-2"><i className="fa fa-triangle-exclamation me-1"></i>{t('configPanel.mq_drift')}</div>
      )}
      {cfg.raw != null && cfg.volts != null && cfg.vcc != null && cfg.rs != null && (
        <div className="text-muted small font-monospace mb-2">
          {t('configPanel.mq_signal', {
            raw: cfg.raw,
            volts: cfg.volts.toFixed(3),
            vcc: cfg.vcc.toFixed(2),
            source: t(cfg.vccSource === "dc" ? 'configPanel.mq_vccDc' : 'configPanel.mq_vccFixed'),
            rs: kOhm(cfg.rs),
          })}
        </div>
      )}
      <div className="text-muted small mb-3">{t('configPanel.mq_hint')}</div>

      <div className="mb-3">
        <Button variant="primary" size="sm" disabled={busy}
          onClick={() => calibrate("air", 0, t('configPanel.mq_airConfirm'))}>
          <i className="fa fa-wind me-2"></i>{t('configPanel.mq_air')}
        </Button>
        <div className="text-muted small mt-1">{t('configPanel.mq_airHint')}</div>
      </div>

      <div className="mb-3">
        <div className="fw-semibold mb-1">{t('configPanel.mq_ppm')}</div>
        <Row className="g-2 align-items-center">
          <Col xs="12" sm="6">
            <Form.Select size="sm" aria-label={t('configPanel.mq_ppmSource')} value={refId}
              onChange={e => setRefId(e.target.value === "manual" ? "manual" : +e.target.value)}>
              {references.map(d => <option key={d.id} value={d.id}>{d.name} ({d.kindValue("co2")?.toFixed(0)} ppm)</option>)}
              <option value="manual">{t('configPanel.mq_ppmManual')}</option>
            </Form.Select>
          </Col>
          <Col xs="7" sm="3">
            <Form.Control size="sm" type="number" min={300} max={10000} value={ppm}
              disabled={refId !== "manual"} onChange={e => setPpm(+e.target.value)}/>
          </Col>
          <Col xs="5" sm="3">
            <Button variant="outline-primary" size="sm" disabled={busy || !(ppm >= 300 && ppm <= 10000)}
              onClick={() => calibrate("ppm", ppm, t('configPanel.mq_ppmConfirm', { ppm }))}>
              <i className="fa fa-crosshairs"></i> ppm
            </Button>
          </Col>
        </Row>
        <div className="text-muted small mt-1">{t('configPanel.mq_ppmHint')}</div>
      </div>

      <div className="mb-3">
        <div className="fw-semibold mb-1">{t('configPanel.mq_setR0')}</div>
        <Row className="g-2 align-items-center">
          <Col xs="7" sm="5">
            <Form.Control size="sm" type="number" min={1} value={manualR0} onChange={e => setManualR0(+e.target.value)}/>
          </Col>
          <Col xs="5" sm="3">
            <Button variant="outline-secondary" size="sm" disabled={busy || !(manualR0 >= 1)}
              onClick={() => calibrate("r0", manualR0, t('configPanel.mq_restoreConfirm', { r0: kOhm(manualR0) }))}>
              <i className="fa fa-floppy-disk"></i> Ω
            </Button>
          </Col>
        </Row>
        {cfg.prevR0 != null && cfg.prevR0 > 0 && (
          <Button variant="link" size="sm" className="px-0" disabled={busy}
            onClick={() => calibrate("r0", cfg.prevR0!, t('configPanel.mq_restoreConfirm', { r0: kOhm(cfg.prevR0!) }))}>
            <i className="fa fa-rotate-left me-1"></i>{t('configPanel.mq_restore', { r0: kOhm(cfg.prevR0) })}
          </Button>
        )}
      </div>

      <Button variant="link" size="sm" className="px-0 mb-2" onClick={() => setShowSettings(s => !s)}>
        <i className={"fa me-1 " + (showSettings ? "fa-chevron-down" : "fa-chevron-right")}></i>{t('configPanel.mq_settings')}
      </Button>
      <Collapse in={showSettings}>
        <div>
          <Form.Check type="switch" id="mq-enabled" className="mb-2" label={t('configPanel.mq_enabled')}
            checked={settings.enabled} onChange={() => setSettings({ ...settings, enabled: !settings.enabled })}/>
          <SettingsForm value={settings} inputs={cfg.inputs} onChange={setSettings}/>
          <Button variant="success" size="sm" disabled={busy} onClick={() => save(settings)}>
            <i className="fa fa-floppy-disk me-2"></i>{t('configPanel.mq_save')}
          </Button>
        </div>
      </Collapse>

      <div className="mt-2">{status}</div>
    </>
  );
}
