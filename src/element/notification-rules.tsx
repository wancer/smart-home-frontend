import { useEffect, useState } from "react";
import { Button, Form, InputGroup } from "react-bootstrap";
import { TFunction } from "i18next";
import { formatDuration } from "../format";
import { useTranslation } from "react-i18next";
import HttpApi, { HttpError } from "../api/http";
import DeviceEvent from "../api/types/device";
import {
  DeviceNotifications,
  MAX_DURATION_SEC,
  MAX_MESSAGE_LENGTH,
  NOTIFICATION_KINDS,
  NotificationKind,
  NotificationRule,
  NotificationRuleInput,
  THRESHOLD_KINDS,
} from "../api/types/notification";
import { useToasts } from "./use-toasts";
import { Series } from "../api/types/series";
import { kindName, seriesLabel, unitLabel } from "../kinds";

type Props = { api: HttpApi; device: DeviceEvent };

const usesThreshold = (k: NotificationKind) => THRESHOLD_KINDS.includes(k);
// Kinds with a follow-up message: threshold kinds (back to normal) and offline (back online).
const hasRecovery = (k: NotificationKind) => usesThreshold(k) || k === "offline";
const recoveryKey = (k: NotificationKind, base: "notifyRecovery" | "notifiesRecovery") =>
  `notifications.${base}${k === "offline" ? "Online" : ""}`;

function describeError(e: unknown, fallback: string): string {
  if (e instanceof HttpError && e.detail.trim()) return e.detail.trim();
  return fallback;
}

/** The watched series' name; a legacy rule without one shows its old metric (a kind). */
function ruleSeriesName(t: TFunction, r: NotificationRuleInput & { metric?: string }, series: Series[]): string {
  const s = series.find(x => x.id === r.seriesId);
  if (s) return seriesLabel(t, s, series);
  return r.metric ? `${kindName(t, r.metric)} (${t("notifications.noSeries")})` : t("notifications.noSeries");
}

function withUnit(s: Series | undefined, value: number): string {
  const unit = s?.unit;
  if (!unit) return String(value);
  return unit === "%" || unit === "°C" ? `${value}${unit}` : `${value} ${unit}`;
}

function summarizeRule(t: TFunction, r: NotificationRuleInput & { metric?: string }, series: Series[]): string {
  const timed = r.duration > 0;
  const d = timed ? formatDuration(t, r.duration) : "";
  switch (r.kind) {
    case "offline":
      return timed ? t("notifications.sumOfflineFor", { d }) : t("notifications.sumOffline");
    case "online":
      return timed ? t("notifications.sumOnlineAfter", { d }) : t("notifications.sumOnline");
    case "above":
    case "below": {
      const s = series.find(x => x.id === r.seriesId);
      const params = { metric: ruleSeriesName(t, r, series), value: withUnit(s, r.threshold), d };
      const key = r.kind === "above" ? "sumAbove" : "sumBelow";
      return t(`notifications.${key}${timed ? "For" : ""}`, params);
    }
    default:
      return r.kind;
  }
}

const toInput = (r: NotificationRule): NotificationRuleInput => ({
  kind: r.kind,
  seriesId: r.seriesId,
  threshold: r.threshold,
  duration: r.duration,
  notifyRecovery: r.notifyRecovery,
  message: r.message,
  enabled: r.enabled,
});

// ---- section (rendered inside the device config panel's "notifications" popup) -------------------------------------------------------------

// Mount with key={device.id} so state resets on device change.
export default function NotificationRules({ api, device }: Props) {
  const { t } = useTranslation();
  const { toast, toastNode } = useToasts();
  const deviceId = device.id;

  const [data, setData] = useState<DeviceNotifications | undefined>(undefined);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState<Set<number>>(new Set());
  const [editor, setEditor] = useState<{ rule: NotificationRule | null } | null>(null);

  const fetchData = (isCancelled: () => boolean = () => false) =>
    api.notifications(deviceId)
      .then(d => { if (!isCancelled()) setData(d); })
      .catch(e => { console.error((e as Error).message); if (!isCancelled()) setLoadError(true); });

  useEffect(() => {
    let cancelled = false;
    fetchData(() => cancelled);
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, deviceId]);

  const retry = () => { setLoadError(false); fetchData(); };

  const replaceRule = (rule: NotificationRule) =>
    setData(prev => prev && ({ ...prev, rules: prev.rules.map(r => (r.id === rule.id ? rule : r)) }));

  const toggleEnabled = async (r: NotificationRule) => {
    if (busy.has(r.id)) return;
    setBusy(prev => new Set(prev).add(r.id));
    try {
      replaceRule(await api.updateNotification(deviceId, r.id, { ...toInput(r), enabled: !r.enabled }));
    } catch (e) {
      console.error((e as Error).message);
      toast(describeError(e, t("notifications.toggleFailed")), "danger");
    } finally {
      setBusy(prev => { const n = new Set(prev); n.delete(r.id); return n; });
    }
  };

  const remove = async (r: NotificationRule) => {
    if (!confirm(t("notifications.deleteConfirm", { name: summarizeRule(t, r, data?.series ?? []) }))) return;
    try {
      await api.deleteNotification(deviceId, r.id);
      setData(prev => prev && ({ ...prev, rules: prev.rules.filter(x => x.id !== r.id) }));
    } catch (e) {
      console.error((e as Error).message);
      toast(describeError(e, t("notifications.deleteFailed")), "danger");
    }
  };

  const onSaved = (rule: NotificationRule, created: boolean) => {
    setEditor(null);
    if (created) setData(prev => prev && ({ ...prev, rules: [...prev.rules, rule] }));
    else replaceRule(rule);
  };

  return (
    <div>
      {editor && data ? (
        <RuleEditor
          api={api}
          deviceId={deviceId}
          rule={editor.rule}
          series={data.series}
          onClose={() => setEditor(null)}
          onSaved={onSaved}
        />
      ) : (
      <>
      <div className="d-flex justify-content-end mb-3">
        <Button variant="primary" size="sm" disabled={!data} onClick={() => setEditor({ rule: null })}>
          <i className="fa-solid fa-plus me-1"></i>{t("notifications.add")}
        </Button>
      </div>

      {data && !data.telegramConfigured && (
        <div className="alert alert-warning">
          <i className="fa-solid fa-triangle-exclamation me-2"></i>
          {t("notifications.notConfiguredPre")} <code>TELEGRAM_BOT_TOKEN</code> {t("notifications.and")} <code>TELEGRAM_CHAT_ID</code> {t("notifications.notConfiguredPost")}
        </div>
      )}

      {!data && !loadError && (
        <div className="text-center py-5">
          <div className="spinner-border" role="status"><span className="visually-hidden">{t("app.loading")}</span></div>
        </div>
      )}

      {loadError && (
        <div className="alert alert-danger d-flex justify-content-between align-items-center">
          <span>{t("notifications.loadError")}</span>
          <Button variant="outline-danger" size="sm" onClick={retry}>{t("notifications.retry")}</Button>
        </div>
      )}

      {data && data.rules.length === 0 && <div className="text-center text-muted py-4">{t("notifications.empty")}</div>}

      {data && data.rules.map(r => (
        <div key={r.id} className={"card mb-3" + (r.enabled ? "" : " opacity-75")}>
          <div className="card-body">
            <div className="d-flex justify-content-between align-items-start gap-2">
              <div className="min-w-0">
                <div className="fw-bold">
                  {summarizeRule(t, r, data.series)}
                  {r.active && (
                    <span className="badge text-bg-danger ms-2 align-middle" title={t("notifications.activeHint")}>
                      {t("notifications.active")}
                    </span>
                  )}
                </div>
                {hasRecovery(r.kind) && r.notifyRecovery && (
                  <div className="small text-muted">
                    <i className="fa-solid fa-rotate-left me-1"></i>{t(recoveryKey(r.kind, "notifiesRecovery"))}
                  </div>
                )}
                {r.message && (
                  <div className="small text-muted text-break">
                    <i className="fa-regular fa-message me-1"></i>{r.message}
                  </div>
                )}
              </div>
              <Form.Check
                type="switch"
                id={`notification-enabled-${r.id}`}
                className="fs-4"
                aria-label={t("notifications.enabled")}
                checked={r.enabled}
                disabled={busy.has(r.id)}
                onChange={() => toggleEnabled(r)}
              />
            </div>
            <div className="d-flex gap-2 mt-3">
              <Button variant="outline-secondary" onClick={() => setEditor({ rule: r })} aria-label={t("notifications.edit")}>
                <i className="fa-solid fa-pen"></i>
              </Button>
              <Button variant="outline-danger" onClick={() => remove(r)} aria-label={t("notifications.remove")}>
                <i className="fa-solid fa-trash"></i>
              </Button>
            </div>
          </div>
        </div>
      ))}
      </>
      )}
      {toastNode}
    </div>
  );
}

// ---- editor --------------------------------------------------------------

/** A preset's `seriesKind` picks the device's first visible series of that kind. */
type Preset = { key: string; seriesKind?: string; input: Omit<NotificationRuleInput, "enabled" | "message" | "seriesId"> };

const PRESETS: Preset[] = [
  { key: "presetOffline", input: { kind: "offline", threshold: 0, duration: 300, notifyRecovery: true } },
  { key: "presetOnline", input: { kind: "online", threshold: 0, duration: 0, notifyRecovery: false } },
  { key: "presetCo2", seriesKind: "co2", input: { kind: "above", threshold: 1000, duration: 0, notifyRecovery: true } },
  { key: "presetHumidity", seriesKind: "humidity", input: { kind: "above", threshold: 70, duration: 0, notifyRecovery: true } },
  { key: "presetApplianceDone", seriesKind: "power", input: { kind: "below", threshold: 5, duration: 300, notifyRecovery: false } },
];

type Draft = {
  kind: NotificationKind;
  /** "" = none picked. */
  seriesId: string;
  threshold: string;
  durationMin: string;
  notifyRecovery: boolean;
  message: string;
  enabled: boolean;
};

function toDraft(r: NotificationRuleInput): Draft {
  return {
    kind: r.kind,
    seriesId: r.seriesId === null ? "" : String(r.seriesId),
    threshold: String(r.threshold),
    durationMin: String(+(r.duration / 60).toFixed(2)),
    notifyRecovery: r.notifyRecovery,
    message: r.message,
    enabled: r.enabled,
  };
}

function durationSec(d: Draft): number | null {
  if (d.durationMin.trim() === "") return null;
  const min = Number(d.durationMin);
  if (!isFinite(min)) return null;
  const sec = Math.round(min * 60);
  return sec >= 0 && sec <= MAX_DURATION_SEC ? sec : null;
}

function thresholdValue(d: Draft): number | null {
  if (d.threshold.trim() === "") return null;
  const v = Number(d.threshold);
  return isFinite(v) ? v : null;
}

type EditorProps = {
  api: HttpApi;
  deviceId: number;
  rule: NotificationRule | null;
  series: Series[];
  onClose: () => void;
  onSaved: (rule: NotificationRule, created: boolean) => void;
};

function RuleEditor({ api, deviceId, rule, series, onClose, onSaved }: EditorProps) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<Draft>(() =>
    rule
      ? toDraft(rule)
      : { kind: "offline", seriesId: "", threshold: "", durationMin: "0", notifyRecovery: false, message: "", enabled: true });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const patch = (p: Partial<Draft>) => setDraft(prev => ({ ...prev, ...p }));

  // visible series, plus the rule's current one even if it's hidden now
  const options = series.filter(s => !s.hidden || String(s.id) === draft.seriesId);
  const hasSeries = options.length > 0;
  const kinds = NOTIFICATION_KINDS.filter(k => !usesThreshold(k) || hasSeries || k === rule?.kind);
  const presetSeries = (p: Preset) => p.seriesKind ? options.find(s => s.kind === p.seriesKind) : undefined;
  const presets = rule ? [] : PRESETS.filter(p => !p.seriesKind || presetSeries(p));
  const picked = series.find(s => String(s.id) === draft.seriesId);

  const changeKind = (kind: NotificationKind) =>
    patch(usesThreshold(kind) && !draft.seriesId ? { kind, seriesId: options[0] ? String(options[0].id) : "" } : { kind });

  const applyPreset = (p: Preset) =>
    setDraft(prev => toDraft({ ...p.input, seriesId: presetSeries(p)?.id ?? null, message: prev.message, enabled: prev.enabled }));

  const threshold = usesThreshold(draft.kind);
  const dur = durationSec(draft);
  const thr = thresholdValue(draft);
  const valid =
    dur !== null &&
    draft.message.length <= MAX_MESSAGE_LENGTH &&
    (!threshold || (picked !== undefined && thr !== null));

  const save = async () => {
    if (!valid) return;
    setSaving(true);
    setError(null);
    const input: NotificationRuleInput = {
      kind: draft.kind,
      seriesId: threshold && picked ? picked.id : null,
      threshold: threshold ? (thr as number) : 0,
      duration: dur as number,
      notifyRecovery: hasRecovery(draft.kind) && draft.notifyRecovery,
      message: draft.message.trim(),
      enabled: draft.enabled,
    };
    try {
      const saved = rule
        ? await api.updateNotification(deviceId, rule.id, input)
        : await api.createNotification(deviceId, input);
      onSaved(saved, !rule);
    } catch (e) {
      console.error((e as Error).message);
      setError(describeError(e, t("notifications.saveFailed")));
      setSaving(false);
    }
  };

  return (
    <div>
      <h5 className="mb-3">{rule ? t("notifications.edit") : t("notifications.add")}</h5>
      <div>
        {error && <div className="alert alert-danger" style={{ whiteSpace: "pre-wrap" }}>{error}</div>}

        {presets.length > 0 && (
          <div className="mb-3">
            <Form.Label>{t("notifications.presets")}</Form.Label>
            <div className="d-flex flex-wrap gap-2">
              {presets.map(p => (
                <Button key={p.key} variant="outline-primary" size="sm" onClick={() => applyPreset(p)}>
                  {t("notifications." + p.key)}
                </Button>
              ))}
            </div>
          </div>
        )}

        <Form.Group className="mb-3">
          <Form.Label>{t("notifications.kind")}</Form.Label>
          <Form.Select size="lg" value={draft.kind} onChange={e => changeKind(e.target.value as NotificationKind)}>
            {kinds.map(k => <option key={k} value={k}>{t("notifications.kind_" + k)}</option>)}
          </Form.Select>
        </Form.Group>

        {threshold && (
          <>
            <Form.Group className="mb-3">
              <Form.Label>{t("notifications.metric")}</Form.Label>
              <Form.Select
                value={picked ? draft.seriesId : ""}
                isInvalid={!picked}
                onChange={e => patch({ seriesId: e.target.value })}
              >
                {!picked && <option value="">{rule?.metric ? ruleSeriesName(t, rule, series) : t("notifications.pickMetric")}</option>}
                {options.map(s => <option key={s.id} value={String(s.id)}>{seriesLabel(t, s, series)}</option>)}
              </Form.Select>
            </Form.Group>

            <Form.Group className="mb-3">
              <Form.Label>{t("notifications.threshold")}</Form.Label>
              <InputGroup>
                <Form.Control
                  type="number"
                  inputMode="decimal"
                  step="any"
                  value={draft.threshold}
                  isInvalid={draft.threshold !== "" && thr === null}
                  onChange={e => patch({ threshold: e.target.value })}
                />
                {picked && unitLabel(picked) && <InputGroup.Text>{unitLabel(picked)}</InputGroup.Text>}
              </InputGroup>
            </Form.Group>
          </>
        )}

        <Form.Group className="mb-3">
          <Form.Label>{t(draft.kind === "online" ? "notifications.durationOnline" : "notifications.duration")}</Form.Label>
          <InputGroup>
            <Form.Control
              type="number"
              inputMode="decimal"
              min={0}
              max={MAX_DURATION_SEC / 60}
              step="any"
              value={draft.durationMin}
              isInvalid={dur === null}
              onChange={e => patch({ durationMin: e.target.value })}
            />
            <InputGroup.Text>{t("notifications.minutes")}</InputGroup.Text>
          </InputGroup>
          <Form.Text>{t("notifications.durationHint")}</Form.Text>
        </Form.Group>

        {hasRecovery(draft.kind) && (
          <Form.Check
            className="mb-3"
            type="checkbox"
            id="notification-editor-recovery"
            label={t(recoveryKey(draft.kind, "notifyRecovery"))}
            checked={draft.notifyRecovery}
            onChange={e => patch({ notifyRecovery: e.target.checked })}
          />
        )}

        <Form.Group className="mb-3">
          <Form.Label>{t("notifications.message")}</Form.Label>
          <Form.Control
            value={draft.message}
            maxLength={MAX_MESSAGE_LENGTH}
            placeholder={t("notifications.messagePlaceholder")}
            onChange={e => patch({ message: e.target.value })}
          />
          <Form.Text>{t("notifications.messageHint")} ({draft.message.length}/{MAX_MESSAGE_LENGTH})</Form.Text>
        </Form.Group>

        <Form.Check
          type="switch"
          id="notification-editor-enabled"
          label={t("notifications.enabled")}
          checked={draft.enabled}
          onChange={e => patch({ enabled: e.target.checked })}
        />

        {valid && (
          <div className="text-muted small mt-3">
            <i className="fa-solid fa-eye me-1"></i>
            {summarizeRule(t, {
              kind: draft.kind, seriesId: picked?.id ?? null, threshold: thr ?? 0, duration: dur ?? 0,
              notifyRecovery: draft.notifyRecovery, message: draft.message, enabled: draft.enabled,
            }, series)}
          </div>
        )}
      </div>
      <div className="d-flex justify-content-end gap-2 mt-3 pt-3 border-top">
        <Button variant="secondary" onClick={onClose}>{t("notifications.cancel")}</Button>
        <Button variant="primary" onClick={save} disabled={!valid || saving}>
          {saving ? t("notifications.saving") : t("notifications.save")}
        </Button>
      </div>
    </div>
  );
}
