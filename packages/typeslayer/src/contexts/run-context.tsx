import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  type TaskProgress,
  useCancelGeneration,
  useClearOutputs,
  useGenerateAll,
} from "../hooks/tauri-hooks";

/** Why a run stopped. Without `stdout` and `stderr`, it's not from the compiler. */
export interface Failure {
  summary: string;
  stdout: string | null;
  stderr: string | null;
}

interface Run {
  /** When it started, or null if there's nothing running */
  startedAt: number | null;
  failure: Failure | null;
  isStopping: boolean;
  run: () => Promise<void>;
  cancel: () => Promise<void>;
  clear: () => Promise<void>;
  dismissFailure: () => void;
  /** The logo is shown for a moment after a run, until everything is loaded */
  isRevealing: boolean;
  onRevealed: () => void;
}

const RunContext = createContext<Run | null>(null);

export const useRun = () => {
  const context = useContext(RunContext);
  if (!context) {
    throw new Error("useRun must be used within a RunProvider");
  }
  return context;
};

const toFailure = (error: unknown): Failure => {
  const message = (error instanceof Error ? error.message : String(error))
    .replace(/^InvokeError:\s*/i, "")
    .trim();
  const quoted = message.match(/^"([\s\S]*)"$/);
  const text = (quoted ? quoted[1].replace(/\\"/g, '"') : message).trim();

  const [summary, output] = text.split(/STDOUT:([\s\S]*)/);
  if (output === undefined) {
    return { summary: text, stdout: null, stderr: null };
  }
  const [stdout, stderr] = output.split(/STDERR:([\s\S]*)/);
  return {
    summary: summary.trim(),
    stdout: stdout.trim() || null,
    stderr: stderr?.trim() || null,
  };
};

/** Runs the compiler and everything after it. It's the same run on every page, so it can't belong to one of them. */
export const RunProvider = ({ children }: { children: ReactNode }) => {
  const queryClient = useQueryClient();
  const { mutateAsync: generateAll } = useGenerateAll();
  const { mutateAsync: cancelGeneration } = useCancelGeneration();
  const { mutateAsync: clearOutputs } = useClearOutputs();
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [isStopping, setIsStopping] = useState(false);
  const [isRevealing, setIsRevealing] = useState(false);

  const run = useCallback(async () => {
    if (startedAt !== null) {
      return;
    }
    setStartedAt(Date.now());
    const measuring = queryClient.getQueryData<TaskProgress | null>([
      "task",
      "measure_checkers",
    ]);
    if (measuring && !measuring.done) {
      // both at the same time would make both slower
      await cancelGeneration().catch(() => {});
    }
    setFailure(null);
    // from the run before
    void queryClient.resetQueries({ queryKey: ["task"] });
    try {
      await generateAll();
      setIsRevealing(true);
    } catch (error) {
      const failure = toFailure(error);
      if (!failure.summary.toLowerCase().includes("cancel")) {
        setFailure(failure);
      }
    } finally {
      setStartedAt(null);
    }
  }, [startedAt, generateAll, cancelGeneration, queryClient]);

  const stop = useCallback(async (action: () => Promise<void>) => {
    setIsStopping(true);
    try {
      await action();
      setFailure(null);
    } catch (error) {
      console.error(error);
      setFailure(toFailure(error));
    } finally {
      setIsStopping(false);
    }
  }, []);

  const cancel = useCallback(
    () => stop(() => cancelGeneration()),
    [stop, cancelGeneration],
  );
  const clear = useCallback(
    () => stop(() => clearOutputs(false)),
    [stop, clearOutputs],
  );
  const dismissFailure = useCallback(() => setFailure(null), []);
  const onRevealed = useCallback(() => setIsRevealing(false), []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        event.preventDefault();
        void run();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [run]);

  const value = useMemo(
    () => ({
      startedAt,
      failure,
      isStopping,
      run,
      cancel,
      clear,
      dismissFailure,
      isRevealing,
      onRevealed,
    }),
    [
      startedAt,
      failure,
      isStopping,
      run,
      cancel,
      clear,
      dismissFailure,
      isRevealing,
      onRevealed,
    ],
  );

  return <RunContext.Provider value={value}>{children}</RunContext.Provider>;
};
