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

/** Renders log arguments the way an appender would, including nested objects. */
function render(args: unknown[]): string {
  return args
    .map((arg) => {
      if (typeof arg === "string") return arg;
      if (arg instanceof Error) return `${arg.name}: ${arg.message}`;
      return JSON.stringify(arg, (_key, value: unknown) =>
        Buffer.isBuffer(value) ? value.toString() : value,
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

describe("cleanup", () => {
  it("removes the MLLP framing and keeps the segments", () => {
    const message =
      "MSH|^~\\&|RECEIVER|FAC|SENDER|FAC|20251009140009||ACK|1|P|2.5\r" +
      "MSA|AA|MSG-OK-1|Test ACK\r";

    expect(cleanup(`\u000b${message}\u001c\r`)).toBe(message);
  });
});
