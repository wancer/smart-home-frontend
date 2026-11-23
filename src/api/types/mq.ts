/** Hardware settings of an MQ-xxx gas sensor on a Tasmota analog input ("ADC Input"). */
export type MqSettings = {
    enabled: boolean;
    /** ANALOG key, e.g. A1. */
    input: string;
    /** Load resistor on the module, Ω. */
    loadOhm: number;
    /** ADC full scale, V. */
    adcVolts: number;
    /** Raw value at full scale. */
    adcMax: number;
    /** GPIO voltage / module output; 1 = no divider (a series resistor isn't one). */
    divider: number;
    /** Module supply when no DC monitor (INA219) reports it, V. */
    supplyVolts: number;
};

/** MQ-xxx gas sensor setup and calibration (GET/PUT /api/devices/{id}/mq). */
export type MqConfig = {
    settings: MqSettings;
    /** ANALOG keys in the last telemetry. */
    inputs: string[];
    /** Live reading; null without one (not enabled, offline, input missing). */
    raw: number | null;
    volts: number | null;
    vcc: number | null;
    /** "dc" = measured by the DC monitor (INA219), "fixed" = the configured supply. */
    vccSource: "dc" | "fixed" | null;
    /** Sensor resistance, Ω, uncorrected. */
    rs: number | null;
    /** Temperature/humidity corrected, 1 min average, Ω. */
    rsAvg: number | null;
    /** R0 / rsAvg: 1.0 = the calibration air; null without a reading or not calibrated. */
    ratio: number | null;
    /** Rs in the calibration air, Ω; 0 = not calibrated. */
    r0: number;
    prevR0: number | null;
    /** Unix time of the last R0 change. */
    changedAt: number | null;
};

/** air = the current air is 1.0, ppm = against a known CO₂ value, r0 = set R0. */
export type MqCalibrationMode = "air" | "ppm" | "r0";
