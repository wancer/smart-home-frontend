import { Series, parseSeries } from "./series";

export type NotificationKind = "offline" | "online" | "above" | "below";

export const NOTIFICATION_KINDS: NotificationKind[] = ["offline", "online", "above", "below"];

export const THRESHOLD_KINDS: NotificationKind[] = ["above", "below"];

/** Upper bounds enforced by the backend. */
export const MAX_DURATION_SEC = 604800;
export const MAX_MESSAGE_LENGTH = 255;

export interface NotificationRuleInput {
    kind: NotificationKind;
    /** above/below: the watched series. */
    seriesId: number | null;
    threshold: number;
    /** Seconds. */
    duration: number;
    notifyRecovery: boolean;
    message: string;
    enabled: boolean;
}

export interface NotificationRule extends NotificationRuleInput {
    id: number;
    active: boolean;
    /** Legacy metric (a kind) of a rule made before series whose series wasn't found (rule disabled); "" otherwise. */
    metric: string;
}

export interface DeviceNotifications {
    telegramConfigured: boolean;
    /** The device's series; threshold rules pick one. */
    series: Series[];
    rules: NotificationRule[];
}

type RawRule = Partial<NotificationRule> & Pick<NotificationRule, "id" | "kind">;

/** The backend omits empty / zero / false fields; fill them back in. */
export function parseNotificationRule(raw: RawRule): NotificationRule {
    return {
        id: raw.id,
        kind: raw.kind,
        seriesId: raw.seriesId ?? null,
        metric: raw.metric ?? "",
        threshold: raw.threshold ?? 0,
        duration: raw.duration ?? 0,
        notifyRecovery: raw.notifyRecovery ?? false,
        message: raw.message ?? "",
        enabled: raw.enabled ?? false,
        active: raw.active ?? false,
    };
}

export function parseDeviceNotifications(raw: { telegramConfigured?: boolean; series?: unknown; rules?: RawRule[] }): DeviceNotifications {
    return {
        telegramConfigured: raw.telegramConfigured ?? false,
        series: parseSeries(raw.series),
        rules: (raw.rules ?? []).map(parseNotificationRule),
    };
}
