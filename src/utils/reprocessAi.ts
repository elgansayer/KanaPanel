export type ReprocessMode = 'local' | 'smart' | 'ai';

/** Reserve one conversion only when the reprocess request can actually reach Gemini. */
export function needsReprocessReservation(mode: ReprocessMode, allowAiHelp: boolean, serverHasAi: boolean): boolean {
  return mode === 'ai' || (mode === 'smart' && allowAiHelp && serverHasAi);
}

/**
 * A Smart job with no credits still runs local OCR, but must not call Gemini.
 * A full AI job is refused when its reservation failed.
 */
export function resolveReprocessAi(
  mode: ReprocessMode,
  allowAiHelp: boolean,
  serverHasAi: boolean,
  reservationOk: boolean | null,
): { rejected: boolean; aiAvailable: boolean } {
  const funded = serverHasAi && reservationOk !== false;
  if (mode === 'ai') return { rejected: !funded, aiAvailable: funded };
  if (mode === 'smart' && allowAiHelp && serverHasAi && reservationOk === true) {
    return { rejected: false, aiAvailable: true };
  }
  return { rejected: false, aiAvailable: false };
}
