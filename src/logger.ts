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

export function toLogger(logger?: MllpLogFunction | MllpLogger): MllpLogger {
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
  return logger;
}
