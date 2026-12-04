/**
 * Logger with level methods. Message content, which may hold patient data, is
 * only ever passed to `trace`.
 */
export interface MllpLogger {
  trace(msg: string, ...data: unknown[]): void;
  debug(msg: string, ...data: unknown[]): void;
  info(msg: string, ...data: unknown[]): void;
  warn(msg: string, ...data: unknown[]): void;
  error(msg: string, ...data: unknown[]): void;
}

/**
 * Plain log function, as accepted since 2.x. It receives everything except
 * the TRACE output, so it never sees message content.
 */
export type MllpLogFunction = (msg: string, ...data: unknown[]) => void;

const noop = (): void => undefined;

const SILENT: MllpLogger = {
  trace: noop,
  debug: noop,
  info: noop,
  warn: noop,
  error: noop,
};

const LEVELS = ["trace", "debug", "info", "warn", "error"] as const;

/**
 * Builds the logger the library works with. A level the given logger does not
 * have (winston, for example, has no `trace`) is silent instead of throwing
 * on the first entry.
 */
export function toLogger(
  logger?: MllpLogFunction | Partial<MllpLogger>,
): MllpLogger {
  if (logger === undefined || logger === null) {
    return SILENT;
  }
  if (typeof logger === "function") {
    return {
      trace: noop,
      debug: logger,
      info: logger,
      warn: logger,
      error: logger,
    };
  }
  const complete = { ...SILENT };
  for (const level of LEVELS) {
    // Looked up on every call: loggers such as pino replace their level
    // methods when the level changes at runtime. Called on the logger, so
    // loggers that rely on `this` keep working.
    complete[level] = (msg, ...data) => {
      const method = logger[level];
      if (typeof method === "function") {
        method.call(logger, msg, ...data);
      }
    };
  }
  return complete;
}
