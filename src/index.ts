import net from "net";
import EventEmitter from "events";
import type { DecodeErrorHandler } from "@sourceblock-ug/sb-sl7";
import { decode, Message } from "@sourceblock-ug/sb-sl7";
import {
  describeConfiguredCharset,
  describeMessageCharset,
  INVALID_MSH18,
  resolveCharset,
} from "./charset";
import type { MllpLogFunction, MllpLogger } from "./logger";
import { toLogger } from "./logger";

export type { MllpLogFunction, MllpLogger } from "./logger";

// The header is a vertical tab character <VT> its hex value is 0x0b.
// The trailer is a field separator character <FS> (hex 0x1c) immediately followed by a carriage return <CR> (hex 0x0d)

const VT = String.fromCharCode(0x0b);
const VTi = 0x0b;
const FS = String.fromCharCode(0x1c); // const FSi = 0x1c;
const CR = String.fromCharCode(0x0d); // const CRi = 0x0d; > \r

export interface Renderable {
  render(): string | Buffer;
}

function isARenderable(obj: unknown): obj is Renderable {
  return (
    typeof obj === "object" &&
    obj !== null &&
    !Buffer.isBuffer(obj) &&
    "render" in obj &&
    typeof obj.render === "function"
  );
}

function getPayload(hl7Data: Buffer | Renderable | string): string | Buffer {
  if (isARenderable(hl7Data)) {
    return hl7Data.render();
  }
  return hl7Data;
}

export const cleanupString = (msg: string, removeParts: string[]): string => {
  return removeParts.reduce((acc, part) => {
    return acc.replace(part, "");
  }, msg);
};

export const cleanup = (msg: string): string => {
  return cleanupString(msg, [VT, FS + CR, FS]);
};

export function mllpSendMessage(
  receivingHost: string,
  receivingPort: number,
  hl7Data: Buffer | Renderable | string,
  callback: (
    err: Error | null,
    response: string | null,
    responseMessage: string | null,
  ) => void,
  logger?: Partial<MllpLogger> | MllpLogFunction,
) {
  // Render Message if it is an object:
  const log = toLogger(logger);
  const payload: string | Buffer = getPayload(hl7Data);

  // Continue with Sending:
  const sendingClient = net.connect(
    {
      host: receivingHost,
      port: receivingPort,
    },
    () => {
      log.debug(`Sending data to ${receivingHost}:${receivingPort}`);
      sendingClient.write(VT, () => {
        sendingClient.write(payload, () => {
          sendingClient.write(FS + CR);
        });
      });
    },
  );

  const terminate = () => {
    log.debug(`closing connection with ${receivingHost}:${receivingPort}`);
    sendingClient.end();
  };

  sendingClient.on("data", (rawAckData) => {
    log.debug(`${receivingHost}:${receivingPort} ACKED data`);

    const responseMessage = rawAckData.toString().replace(VT, "");
    const ackData = responseMessage.split("\r")[1]; // Ack data

    callback(null, cleanup(ackData), cleanup(responseMessage));
    terminate();
  });

  sendingClient.on("error", (error) => {
    log.warn(`${receivingHost}:${receivingPort} couldn't process data`, error);

    callback(error, null, null);
    terminate();
  });
}

export interface MessageResponseEvent {
  id: string;
  ack: string | Renderable | unknown;
}

export interface IncomingMessageEvent extends MessageResponseEvent {
  msg: string;
  hl7: Message;
  buffer: Buffer;
}

export interface MLLPConnectionState {
  host: string;
  port: number;
  connected: boolean;
  remote: null | string;
}

interface OpenSocket {
  sock: net.Socket;
  org: Buffer;
  /** The message as decoded for the event. */
  msg: string;
}

// noinspection JSUnusedGlobalSymbols
/**
 * @constructor MLLPServer
 * @param {string} host a resolvable hostname or IP Address
 * @param {number} port a valid free port for the server to listen on.
 * @param defaultLogger logger with level methods, or a plain log function.
 *   Message content is only ever passed to `trace`; a plain function never
 *   receives it. A level the logger does not have is silent. Without a logger
 *   nothing is logged.
 * @param {number} timeout after which the answer is sended.
 * @param {string} defaultCharset character set (MSH-18 notation, such as
 *   `8859/1`) of messages without MSH-18. Default `UNICODE UTF-8`. A character
 *   set that is not supported is reported once as a warning; such messages
 *   are then read as UTF-8.
 * @param {string} timeoutAck like AA or AE - default is AA
 *
 * @fires MLLPServer#hl7
 *
 * @example
 * const server = new MLLPServer('hl7server.mydomain', 3333, console.log);
 *
 * server.on('hl7', function(message) {
 *  console.log("Message: " + message);
 *  // INSERT Unmarshalling or Processing here
 * });
 *
 * @example
 * <caption>An ACK is sent back to the server</caption>
 *  MSH|^~\&|SOMELAB|SOMELAB|SOMELAB|SOMELAB|20080511103530||ORU^R01|Q335939501T337311002|P|2.3|||
 *  MSA|AA|Q335939501T337311002
 *
 */
export class MLLPServer extends EventEmitter {
  protected readonly HOST: string;

  protected readonly PORT: number;

  protected readonly TIMEOUT: number;

  protected logger: MllpLogger;

  protected charset: string;

  private readonly TIMEOUTS: Record<string, NodeJS.Timeout>;

  private readonly openEvents: Record<string, OpenSocket>;

  protected Server: net.Server;

  protected connectionEventState: MLLPConnectionState;

  private readonly openConnections: net.Socket[] = [];

  private readonly timeoutAck: string;

  constructor(
    host: string,
    port: number,
    defaultLogger?: Partial<MllpLogger> | MllpLogFunction,
    timeout?: number,
    defaultCharset?: string,
    timeoutAck?: string,
  ) {
    super();
    this.HOST = host || "127.0.0.1";
    this.PORT = port || 6969;
    this.TIMEOUT = timeout || 600;
    this.logger = toLogger(defaultLogger);
    this.TIMEOUTS = {};
    this.openEvents = {};
    this.timeoutAck =
      typeof timeoutAck === "string" && timeoutAck.length === 2
        ? timeoutAck.toUpperCase()
        : "AA";
    this.charset = this.checkDefaultCharset(
      defaultCharset !== undefined ? `${defaultCharset}` : "UNICODE UTF-8",
    );
    this.connectionEventState = {
      host: this.HOST,
      port: this.PORT,
      connected: false,
      remote: null,
    };

    try {
      this.Server = net.createServer((sock) => {
        let message: Buffer = Buffer.from("", "binary");
        this.logger.debug(
          `CONNECTED: ${sock.remoteAddress}:${sock.remotePort}`,
        );
        this.addSocket(sock);

        sock.on("end", () => {
          // This should not happen, but if it does, tell everyone who is interested
          this.emit("hl7-closed", this.updateState());
          this.logger.debug(`server disconnected ${this.HOST}:${this.PORT}`);
          this.removeSocket(sock);
        });

        /*
         * handling incoming Data. Currently only one message per Connection is supported.
         */
        sock.on("data", (data) => {
          message = Buffer.concat([message, data]);

          while (message.indexOf(FS + CR) > -1) {
            let subBuffer = message.subarray(0, message.indexOf(FS + CR));
            message = message.subarray(message.indexOf(FS + CR) + 2);
            if (subBuffer.indexOf(VTi) > -1) {
              subBuffer = subBuffer.subarray(subBuffer.indexOf(VTi) + 1);
            }
            this.handleIncomingMessage(subBuffer, sock);
          }

          if (message.indexOf(VTi) > 0) {
            // got a new Message indicator - but there is something before that message - handle as (not proper closed) message:
            const unwrappedBuffer = message.subarray(0, message.indexOf(VTi));
            message = message.subarray(message.indexOf(VTi) + 1);
            this.handleIncomingMessage(unwrappedBuffer, sock);
          }
        });

        // emit incoming errors on the Sock to the outside world
        sock.on("error", (err) => {
          this.emit("hl7-error", err);
        });

        sock.on("close", () => {
          this.logger.debug(`CLOSED: ${sock.remoteAddress} ${sock.remotePort}`);
          // Tell the outside world out connection state:
          this.removeSocket(sock);
          this.emit("hl7-disconnected", this.updateState());
        });
      });

      if (this.HOST !== "0.0.0.0") {
        this.Server.listen(this.PORT, this.HOST, () => {
          this.logger.info(`Listen now to ${this.HOST}:${this.PORT}`);
          setImmediate(() => {
            this.emit("hl7-ready", this.updateState());
          });
        });
      } else {
        this.Server.listen(this.PORT, () => {
          this.logger.info(`Listen now to [any]:${this.PORT}`);
          setImmediate(() => {
            this.emit("hl7-ready", this.updateState());
          });
        });
      }

      this.Server.on("close", () => {
        this.emit("hl7-closed", { port: this.PORT, host: this.HOST });
      });

      this.Server.on("error", (err) => {
        // Listening fails asynchronously (a port in use, for example), so it
        // cannot be thrown from the constructor. Without this event a caller
        // waiting for "hl7-ready" would never learn about it. Reported once:
        // whoever listens for the event reports it, otherwise it is logged.
        if (!this.emit("hl7-error", err)) {
          this.logger.error(`Error during MLLP Connection`, err);
        }
      });
    } catch (e) {
      this.logger.error(`Error Listen to ${this.HOST}:${this.PORT}`, e);
      throw new Error(`Error Listen to ${this.HOST}:${this.PORT}`, {
        cause: e,
      });
    }
  }

  /**
   * Checks the default character set once, so a name that is not supported
   * is reported at the start instead of with every message without MSH-18.
   * Such messages are read as UTF-8, as sb-sl7 would do anyway.
   */
  private checkDefaultCharset(name: string): string {
    const charset = resolveCharset(name);
    let supported = true;
    decode(Buffer.from("MSH"), charset, () => {
      supported = false;
    });
    if (supported) {
      return charset;
    }
    this.logger.warn(
      `Default character set ${describeConfiguredCharset(name)} is not supported, messages without MSH-18 are read as UTF-8`,
    );
    return "UNICODE UTF-8";
  }

  /**
   * Reported by sb-sl7 when a message could not be decoded with its character
   * set and was read as UTF-8 instead. MSH-18 comes from the sender, so only
   * a character set of HL7 table 0211 is named above TRACE.
   */
  private readonly onDecodeError: DecodeErrorHandler = (error, charset) => {
    const name = describeMessageCharset(charset);
    if (name !== INVALID_MSH18) {
      this.logger.warn(
        `Could not decode message as ${name}, falling back to UTF-8`,
        error,
      );
      return;
    }
    // The value, and the error that may repeat it, could be message content.
    this.logger.warn(
      `Could not decode message as ${name}, falling back to UTF-8`,
    );
    this.logger.trace(
      `Character set (MSH-18) that could not be decoded: ${JSON.stringify(charset)}`,
      error,
    );
  };

  private handleIncomingMessage(messageBuffer: Buffer, sock: net.Socket) {
    // MSH-18 is read from the message as UTF-8, which is enough for the MSH
    // segment. Without MSH-18 the default character set of the server applies.
    // The ISO names of ASCII, Latin-1 and UTF-8 are passed on as HL7 names.
    // `new Message(buffer)` of sb-sl7 cannot be used: it has no default
    // character set and does not return the decoded text, and rendering the
    // message instead would change its segment separators.
    const utf8 = messageBuffer.toString();
    let data2 = new Message(utf8);
    const charset = resolveCharset(data2.getString("MSH-18") || this.charset);
    const messageString = decode(messageBuffer, charset, this.onDecodeError);
    if (messageString !== utf8) {
      data2 = new Message(messageString);
    }
    let msgId: string = data2.getString("MSH-10");
    if (msgId === "") {
      msgId = Math.random().toString(36).substring(2);
    }

    // Only the id is logged. The content may hold patient data and goes to
    // TRACE exclusively.
    this.logger.info(`Received message ${msgId} (${data2.getString("MSH-9")})`);
    this.logger.trace(
      `Message ${msgId}:\r\n${messageString.replace(/\r/g, "\n")}\r\n\r\n`,
    );

    const event: IncomingMessageEvent = {
      id: msgId,
      ack: this.timeoutAck,
      msg: messageString,
      hl7: data2,
      buffer: messageBuffer,
    };

    if (this.openEvents[msgId] === undefined) {
      // Using a Timeout if no response has been sended within the timeout.
      this.TIMEOUTS[msgId] = setTimeout(() => {
        this.handleAck(event, "timeout");
      }, this.TIMEOUT);

      // Socket and message are kept for the response. The decoded text is
      // kept too, so the response is built from the same text as the event.
      this.openEvents[msgId] = { sock, org: messageBuffer, msg: messageString };

      /**
       * MLLP HL7 Event. Fired when a HL7 Message is received.
       * @event MLLPServer#hl7
       * @type {string}
       * @property {object} Event with the message string (msg), the Msg-ID, the default ACK and the parsed HL7 Object
       */
      this.emit("hl7", event);
    } else {
      // The Message ID is currently already in Progress... send a direkt REJECT-Message
      const ackMsg = Message.createResponse(
        event.hl7,
        "AR",
        "Message already in progress",
      );
      ackMsg.cleanup();
      const ack = ackMsg.render();
      sock.write(VT + ack + FS + CR);
    }
  }

  private updateState(): MLLPConnectionState {
    this.connectionEventState.connected = this.openConnections.length > 0;
    let info = "";
    for (let i = 0; i < this.openConnections.length; i += 1) {
      const openConnection = this.openConnections[i];
      info = `${info}${info.length > 0 ? ", " : ""}${
        openConnection.remoteAddress
      }:${openConnection.remotePort}`;
    }
    this.connectionEventState.remote = info;
    return this.connectionEventState;
  }

  private addSocket(sock: net.Socket): void {
    this.openConnections.push(sock);
    this.emit("hl7-connected", this.updateState());
  }

  private removeSocket(sock: net.Socket): void {
    const idx = this.openConnections.indexOf(sock);
    if (idx >= 0) {
      this.openConnections.splice(idx, 1);
      this.emit("hl7-state", this.updateState());
    }
  }

  public port(): number {
    return this.PORT;
  }

  public isConnected(): boolean {
    return this.connectionEventState.connected;
  }

  public currentRemote(): string | null {
    return this.connectionEventState.remote;
  }

  public static createResponseHeader(data: Message | string | object): string {
    const message = Message.createResponse(data);
    message.cleanup();
    return message.render();
  }

  private handleAck(
    event: IncomingMessageEvent,
    mode: "direct" | "timeout",
  ): boolean {
    if (this.openEvents[event.id] !== undefined) {
      const inMsg = this.openEvents[event.id];
      delete this.openEvents[event.id];

      // prevent Timeout:
      if (this.TIMEOUTS[event.id] !== undefined) {
        clearTimeout(this.TIMEOUTS[event.id]);
        delete this.TIMEOUTS[event.id];
      }

      try {
        let ack;
        if (isARenderable(event.ack)) {
          ack = event.ack.render();
        } else if (
          typeof event.ack === "string" &&
          event.ack.length === 2 &&
          event.hl7
        ) {
          const ackMsg = Message.createResponse(event.hl7, event.ack);
          ackMsg.cleanup();
          ack = ackMsg.render();
        } else if (typeof event.ack === "string") {
          ack = event.ack;
        } else {
          const ackMsg = Message.createResponse(event.hl7, this.timeoutAck);
          ackMsg.cleanup();
          ack = ackMsg.render();
        }
        inMsg.sock.write(VT + ack + FS + CR);
        return true;
      } catch (e) {
        this.logger.error(
          `Error sending response for message ${event.id} in mode ${mode}`,
          e,
        );
      }
    } else {
      this.logger.warn(
        `Response for message ${event.id} already send! Cannot process another response in mode ${mode}`,
      );
    }
    return false;
  }

  public response(event: MessageResponseEvent): boolean {
    if (this.openEvents[event.id] !== undefined) {
      const inMsg = this.openEvents[event.id];
      return this.handleAck(
        {
          // Parsed from the decoded text: the raw buffer would be read
          // without the default character set of the server.
          hl7: new Message(inMsg.msg),
          msg: inMsg.msg,
          buffer: inMsg.org,
          ...event,
        },
        "direct",
      );
    }
    this.logger.warn(
      `Response for message ${event.id} already send! Cannot process another response directly.`,
    );
    return false;
  }

  public sendResponse(msgId: string, ack: string): boolean {
    return this.response({ id: msgId, ack });
  }

  public send(
    receivingHost: string,
    receivingPort: number,
    hl7Data: Buffer | Renderable | string,
    callback: (err: Error | null, response: string | null) => void,
  ) {
    mllpSendMessage(
      receivingHost,
      receivingPort,
      hl7Data,
      callback,
      this.logger,
    );
  }

  public close(done?: (err?: Error) => void) {
    // Do not accept new Connections:
    this.Server.close(done);
    // close all open Connections:
    this.openConnections.forEach(MLLPServer.closeSocket);
    this.openConnections.length = 0;
  }

  private static closeSocket(socket: net.Socket): void {
    let timeout: NodeJS.Timeout | undefined = setTimeout(() => {
      socket.destroy();
      timeout = undefined;
    }, 2000);
    socket.end(() => {
      // Ended
      if (timeout !== undefined) {
        clearTimeout(timeout);
        timeout = undefined;
      }
    });
  }
}
