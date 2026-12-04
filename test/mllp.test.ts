import fs from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Message } from "@sourceblock-ug/sb-sl7";
import type { IncomingMessageEvent, MllpLogger } from "../src/index";
import { cleanup, MLLPServer, mllpSendMessage } from "../src/index";

const HOST = "127.0.0.1";
const FAMILY = "Mustermann";
const MSG_ID = "MSG-4711";
const HL7 =
  `MSH|^~\\&|SENDER|FAC|RECEIVER|FAC|20260101120000||ADT^A08|${MSG_ID}|P|2.5\r` +
  `PID|1||8008008||${FAMILY}^Max||19700131\r`;

type Level = keyof MllpLogger;
interface LogCall {
  level: Level;
  args: unknown[];
}

function createLoggerFixture(): { logger: MllpLogger; calls: LogCall[] } {
  const calls: LogCall[] = [];
  const log =
    (level: Level) =>
    (...args: unknown[]) => {
      calls.push({ level, args });
    };
  return {
    calls,
    logger: {
      trace: log("trace"),
      debug: log("debug"),
      info: log("info"),
      warn: log("warn"),
      error: log("error"),
    },
  };
}

function isSerialisedBuffer(
  value: unknown,
): value is { type: "Buffer"; data: number[] } {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    value.type === "Buffer" &&
    "data" in value &&
    Array.isArray(value.data)
  );
}

/** Renders log arguments the way an appender would, including nested objects. */
function render(args: unknown[]): string {
  return args
    .map((arg) => {
      if (typeof arg === "string") return arg;
      if (arg instanceof Error) return `${arg.name}: ${arg.message}`;
      // JSON.stringify turns a Buffer into { type, data } before the
      // replacer sees it, so that shape is turned back into text.
      return JSON.stringify(arg, (_key, value: unknown) =>
        isSerialisedBuffer(value) ? Buffer.from(value.data).toString() : value,
      );
    })
    .join(" ");
}

const servers: MLLPServer[] = [];
let nextPort = 23400;

async function startServer(
  logger?: ConstructorParameters<typeof MLLPServer>[2],
  timeout = 200,
  charset?: string,
): Promise<MLLPServer> {
  nextPort += 1;
  const server = new MLLPServer(HOST, nextPort, logger, timeout, charset);
  servers.push(server);
  await new Promise<void>((resolve) => {
    server.once("hl7-ready", () => resolve());
  });
  return server;
}

function nextMessage(server: MLLPServer): Promise<IncomingMessageEvent> {
  return new Promise((resolve) => {
    server.once("hl7", (event: IncomingMessageEvent) => resolve(event));
  });
}

function send(
  port: number,
  data: Parameters<typeof mllpSendMessage>[2],
  logger?: Parameters<typeof mllpSendMessage>[4],
): Promise<{
  error: Error | null;
  ack: string | null;
  response: string | null;
}> {
  return new Promise((resolve) => {
    mllpSendMessage(
      HOST,
      port,
      data,
      (error, ack, response) => resolve({ error, ack, response }),
      logger,
    );
  });
}

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
        }),
    ),
  );
});

describe("MLLPServer", () => {
  describe("message exchange", () => {
    it("emits the received message", async () => {
      const server = await startServer();
      const received = nextMessage(server);

      await send(server.port(), HL7);

      const event = await received;
      expect(event.msg).toBe(HL7);
      expect(event.id).toBe(MSG_ID);
      expect(event.hl7.getString("PID-5.1")).toBe(FAMILY);
    });

    it("answers with the default ACK after the timeout", async () => {
      const server = await startServer();

      const result = await send(server.port(), HL7);

      expect(result.error).toBeNull();
      expect(result.ack).toBe(`MSA|AA|${MSG_ID}`);
    });

    it("answers with the response given by the handler", async () => {
      const server = await startServer();
      server.once("hl7", (event: IncomingMessageEvent) => {
        server.sendResponse(
          event.id,
          Message.createResponse(event.hl7, "AE", "nope").render(),
        );
      });

      const result = await send(server.port(), HL7);

      expect(result.ack).toBe(`MSA|AE|${MSG_ID}|nope`);
      expect(result.response).toContain("MSH|");
    });

    it("receives a large message unchanged", async () => {
      const large = fs
        .readFileSync("./test/fixtures/LargeA08.txt", "utf-8")
        .replace(/\n/g, "\r");
      const server = await startServer();
      const received = nextMessage(server);

      await send(server.port(), large);

      expect((await received).msg).toBe(large);
    });

    it("decodes the message with the character set from MSH-18", async () => {
      const server = await startServer();
      const received = nextMessage(server);
      const text =
        "MSH|^~\\&|A|B|C|D|20260101120000||ADT^A08|1|P|2.5||||||8859/1\r" +
        "PID|1||1||Müller\r";

      await send(server.port(), Buffer.from(text, "latin1"));

      expect((await received).hl7.getString("PID-5")).toBe("Müller");
    });

    it("decodes a message without MSH-18 with the default character set", async () => {
      const server = await startServer(undefined, 200, "8859/1");
      const received = nextMessage(server);
      const text =
        "MSH|^~\\&|A|B|C|D|20260101120000||ADT^A08|1|P|2.5\r" +
        "PID|1||1||Müller\r";

      await send(server.port(), Buffer.from(text, "latin1"));

      const event = await received;
      expect(event.msg).toBe(text);
      expect(event.hl7.getString("PID-5")).toBe("Müller");
    });

    it("prefers MSH-18 to the default character set", async () => {
      const server = await startServer(undefined, 200, "8859/1");
      const received = nextMessage(server);
      const text =
        "MSH|^~\\&|A|B|C|D|20260101120000||ADT^A08|1|P|2.5||||||UNICODE UTF-8\r" +
        "PID|1||1||Müller\r";

      await send(server.port(), Buffer.from(text, "utf-8"));

      expect((await received).hl7.getString("PID-5")).toBe("Müller");
    });

    it("uses the first character set of a repeated MSH-18", async () => {
      const server = await startServer();
      const received = nextMessage(server);
      const text =
        "MSH|^~\\&|A|B|C|D|20260101120000||ADT^A08|1|P|2.5||||||8859/1~UNICODE UTF-8\r" +
        "PID|1||1||Müller\r";

      await send(server.port(), Buffer.from(text, "latin1"));

      expect((await received).hl7.getString("PID-5")).toBe("Müller");
    });

    // The response is always written as UTF-8 (see README), which is how
    // mllpSendMessage reads it.
    it("builds the response from the message as decoded with the default character set", async () => {
      const server = await startServer(undefined, 5000, "8859/1");
      const text =
        "MSH|^~\\&|K\u00e4rnten|FAC|RECEIVER|FAC|20260101120000||ADT^A08|ID1|P|2.5\r";
      server.once("hl7", (event: IncomingMessageEvent) => {
        server.sendResponse(event.id, "AA");
      });

      const result = await send(server.port(), Buffer.from(text, "latin1"));

      expect(result.response).toContain("K\u00e4rnten");
    });

    it.each([
      ["ISO IR6", "ascii", "Max"],
      ["ISO IR100", "latin1", "J\u00f6rg"],
      ["ISO IR192", "utf-8", "J\u00f6rg"],
    ] as const)(
      "decodes %s like its HL7 name, without a warning",
      async (charset, encoding, given) => {
        const { logger, calls } = createLoggerFixture();
        const server = await startServer(logger);
        const received = nextMessage(server);
        const text =
          `MSH|^~\\&|A|B|C|D|20260101120000||ADT^A08|1|P|2.5||||||${charset}\r` +
          `PID|1||1||${FAMILY}^${given}\r`;

        await send(server.port(), Buffer.from(text, encoding));

        expect((await received).hl7.getString("PID-5.2")).toBe(given);
        expect(calls.filter((call) => call.level === "warn")).toHaveLength(0);
      },
    );

    it("sends a Message object by rendering it", async () => {
      const server = await startServer();
      const received = nextMessage(server);

      await send(server.port(), new Message(HL7));

      expect((await received).id).toBe(MSG_ID);
    });
  });

  describe("sending to a port nobody listens on", () => {
    it("reports the error", async () => {
      const result = await send(9, HL7);

      expect(result.error).not.toBeNull();
      expect(result.ack).toBeNull();
    });
  });

  describe("listening on a port that is in use", () => {
    it("emits the error instead of hl7-ready", async () => {
      const first = await startServer();
      const { logger, calls } = createLoggerFixture();
      const second = new MLLPServer(HOST, first.port(), logger);
      servers.push(second);
      const ready = vi.fn();
      second.on("hl7-ready", ready);

      const error = await new Promise<NodeJS.ErrnoException>((resolve) => {
        second.once("hl7-error", resolve);
      });

      expect(error.code).toBe("EADDRINUSE");
      expect(ready).not.toHaveBeenCalled();
      // Reported once: the listener got it, so it is not logged as well.
      expect(calls.filter((call) => call.level === "error")).toHaveLength(0);
    });

    it("logs the error when nobody listens for it", async () => {
      const first = await startServer();
      const { logger, calls } = createLoggerFixture();
      const second = new MLLPServer(HOST, first.port(), logger);
      servers.push(second);

      await vi.waitFor(() => {
        expect(calls.filter((call) => call.level === "error")).toHaveLength(1);
      });
    });
  });

  describe("logging", () => {
    it("logs a received message with its id only", async () => {
      const { logger, calls } = createLoggerFixture();
      const server = await startServer(logger);

      await send(server.port(), HL7, logger);

      const aboveTrace = calls
        .filter((call) => call.level !== "trace")
        .map((call) => render(call.args))
        .join("\n");
      expect(aboveTrace).toContain(MSG_ID);
      expect(aboveTrace).not.toContain(FAMILY);
      expect(aboveTrace).not.toContain("PID|");
    });

    it("logs the full message on TRACE", async () => {
      const { logger, calls } = createLoggerFixture();
      const server = await startServer(logger);

      await send(server.port(), HL7);

      const trace = calls
        .filter((call) => call.level === "trace")
        .map((call) => render(call.args))
        .join("\n");
      expect(trace).toContain(FAMILY);
    });

    it("never passes message content to a plain log function", async () => {
      const lines: string[] = [];
      const logFunction = (...args: unknown[]) => {
        lines.push(render(args));
      };
      const server = await startServer(logFunction);

      await send(server.port(), HL7, logFunction);

      expect(lines.join("\n")).toContain(MSG_ID);
      expect(lines.join("\n")).not.toContain(FAMILY);
    });

    it("logs a late response without the message", async () => {
      const { logger, calls } = createLoggerFixture();
      const server = await startServer(logger);
      const received = nextMessage(server);
      await send(server.port(), HL7);
      const event = await received;
      calls.length = 0;

      const accepted = server.response(event);

      expect(accepted).toBe(false);
      expect(calls.map((call) => call.level)).toStrictEqual(["warn"]);
      expect(render(calls[0].args)).toContain(MSG_ID);
      expect(render(calls[0].args)).not.toContain(FAMILY);
    });

    it.each([
      ["a character set that cannot be decoded", "8859/99"],
      ["an unsupported character set", "ISO IR87"],
    ])(
      "reads %s as UTF-8 and warns without content",
      async (_case, charset) => {
        const { logger, calls } = createLoggerFixture();
        const spies = (["log", "info", "warn", "error", "debug"] as const).map(
          (method) => vi.spyOn(console, method).mockImplementation(() => {}),
        );
        const server = await startServer(logger);
        const received = nextMessage(server);
        const text =
          `MSH|^~\\&|A|B|C|D|20260101120000||ADT^A08|${MSG_ID}|P|2.5||||||${charset}\r` +
          `PID|1||1||${FAMILY}^Jörg\r`;

        await send(server.port(), Buffer.from(text, "utf-8"));

        expect((await received).hl7.getString("PID-5.2")).toBe("Jörg");
        const warnings = calls.filter((call) => call.level === "warn");
        expect(warnings).toHaveLength(1);
        expect(render(warnings[0].args)).toContain(charset);
        const aboveTrace = calls
          .filter((call) => call.level !== "trace")
          .map((call) => render(call.args))
          .join("\n");
        expect(aboveTrace).not.toContain(FAMILY);
        expect(aboveTrace).not.toContain("PID|");
        for (const spy of spies) {
          expect(spy).not.toHaveBeenCalled();
        }
      },
    );

    it.each([
      ["the family name", `${FAMILY}^Max 19700131`],
      ["the family name behind 8859/", `8859/${FAMILY}`],
    ])(
      "does not log an MSH-18 that holds %s above TRACE",
      async (_case, charset) => {
        const { logger, calls } = createLoggerFixture();
        const server = await startServer(logger);
        const received = nextMessage(server);
        const text =
          `MSH|^~\\&|A|B|C|D|20260101120000||ADT^A08|${MSG_ID}|P|2.5||||||${charset}\r` +
          `PID|1||1||X^Y\r`;

        await send(server.port(), Buffer.from(text, "utf-8"));
        await received;

        const warnings = calls.filter((call) => call.level === "warn");
        expect(warnings).toHaveLength(1);
        expect(render(warnings[0].args)).toContain("<invalid MSH-18>");
        const aboveTrace = calls
          .filter((call) => call.level !== "trace")
          .map((call) => render(call.args))
          .join("\n")
          .toUpperCase();
        expect(aboveTrace).not.toContain(FAMILY.toUpperCase());
        expect(aboveTrace).not.toContain("19700131");
      },
    );

    it("warns once about a default character set that is not supported", async () => {
      const { logger, calls } = createLoggerFixture();
      const server = await startServer(logger, 200, "ISO-8859-1");
      const text =
        "MSH|^~\\&|A|B|C|D|20260101120000||ADT^A08|1|P|2.5\r" +
        "PID|1||1||J\u00f6rg\r";

      for (const id of ["1", "2"]) {
        const received = nextMessage(server);
        await send(
          server.port(),
          Buffer.from(text.replace("|1|P|", `|${id}|P|`)),
        );
        expect((await received).hl7.getString("PID-5")).toBe("J\u00f6rg");
      }

      const warnings = calls.filter((call) => call.level === "warn");
      expect(warnings).toHaveLength(1);
      expect(render(warnings[0].args)).toContain(
        "Default character set ISO-8859-1 is not supported",
      );
    });

    it("accepts a logger that lacks a level", async () => {
      const { logger, calls } = createLoggerFixture();
      const server = await startServer({
        info: logger.info,
        error: logger.error,
      });

      const received = nextMessage(server);
      await send(server.port(), HL7);

      expect((await received).id).toBe(MSG_ID);
      expect(calls.some((call) => call.level === "info")).toBe(true);
    });

    it("uses a level method that is replaced later", async () => {
      const { logger, calls } = createLoggerFixture();
      const switchable: Partial<MllpLogger> = {};
      const server = await startServer(switchable);
      switchable.info = logger.info;

      await send(server.port(), HL7);

      expect(calls.some((call) => call.level === "info")).toBe(true);
    });

    it("keeps the logger bound to its methods", async () => {
      class CountingLogger {
        entries = 0;

        info() {
          this.entries += 1;
        }
      }
      const logger = new CountingLogger();
      const server = await startServer(logger);

      await send(server.port(), HL7);

      expect(logger.entries).toBeGreaterThan(0);
    });

    it("writes nothing to the console without a logger", async () => {
      const spies = (["log", "info", "warn", "error", "debug"] as const).map(
        (method) => vi.spyOn(console, method).mockImplementation(() => {}),
      );
      const server = await startServer();

      await send(server.port(), HL7);
      await send(9, HL7);

      for (const spy of spies) {
        expect(spy).not.toHaveBeenCalled();
      }
    });
  });
});

describe("render (test helper)", () => {
  it("shows the text of buffers, also nested ones", () => {
    const buffer = Buffer.from(FAMILY);

    expect(render([buffer])).toContain(FAMILY);
    expect(render([{ event: { org: buffer } }])).toContain(FAMILY);
  });
});

describe("cleanup", () => {
  it("removes the MLLP framing and keeps the segments", () => {
    const message =
      "MSH|^~\\&|RECEIVER|FAC|SENDER|FAC|20251009140009||ACK|1|P|2.5\r" +
      "MSA|AA|MSG-OK-1|Test ACK\r";

    expect(cleanup(`\u000b${message}\u001c\r`)).toBe(message);
  });
});
