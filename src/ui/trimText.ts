import type { AircraftData } from '../aircraft/schema';
import { TRIM_AUTHORITY } from '../physics/PoweredAircraft';

/**
 * The trim setting as an angle, degrees: how far it moves the elevator (on the gyro, the rotor
 * head) from neutral with the stick released. Positive is nose up, negative nose down.
 */
export function trimDegrees(data: AircraftData, trim: number): number {
  const r = data.rotor;
  const full = r ? (trim > 0 ? (r.headPitchBackRange_deg ?? r.headPitchRange_deg) : r.headPitchRange_deg) : (data.aero?.elevatorMax_deg ?? 25); // the WW2 fighters fly by the Battle of Britain's aerodynamics
  return Math.max(-1, Math.min(1, trim)) * TRIM_AUTHORITY * full;
}

/** Degrees of trim as the pilot reads them: "+12.0°", "-7.2°", "0.0°". */
export function trimText(deg: number): string {
  const s = deg.toFixed(1);
  return Number(s) === 0 ? '0.0°' : `${deg > 0 ? '+' : ''}${s}°`;
}
