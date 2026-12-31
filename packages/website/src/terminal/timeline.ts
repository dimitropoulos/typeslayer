export interface Session {
  command: string;
  /** What it prints while it's still busy */
  progress?: string;
  output: string;
}

/** Which session is on the screen, and how far it is: every character, a pause, and every line of what it printed */
export interface Moment {
  session: number;
  step: number;
}

const BEFORE_TYPING = 500;
const KEY = 40;
const RUNNING = 1100;
const LINE = 45;
/** Long enough to read what's there */
const READING = 7000;

const linesOf = ({ output }: Session) => output.split("\n").length;

export const lastStep = (session: Session) =>
  session.command.length + 1 + linesOf(session);

/** What there is to see of a session */
export const shownAt = (session: Session, step: number) => ({
  typed: Math.min(step, session.command.length),
  isRunning: step > session.command.length,
  lines: Math.max(0, step - session.command.length - 1),
  isDone: step >= lastStep(session),
});

/** What comes after it and in how many milliseconds, or nothing if that was all */
export const nextMoment = (
  sessions: readonly Session[],
  { session, step }: Moment,
  /** Whether to go to the next command after this one */
  goesOn: boolean,
): { moment: Moment; delay: number } | undefined => {
  const current = sessions[session];
  const { isRunning, lines, isDone } = shownAt(current, step);
  if (isDone) {
    return goesOn && session + 1 < sessions.length
      ? { moment: { session: session + 1, step: 0 }, delay: READING }
      : undefined;
  }
  const delay =
    step === 0
      ? BEFORE_TYPING
      : !isRunning
        ? KEY
        : lines === 0
          ? RUNNING
          : LINE;
  return { moment: { session, step: step + 1 }, delay };
};
