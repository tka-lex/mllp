mllp
====

Fork, for original Readme see below!

# Install:

[![NPM](https://nodei.co/npm/mllp-node-sl7.png)](https://nodei.co/npm/mllp-node-sl7/)

Changes:

- Multi Message Support on a single Socket Connection
- Character set from MSH-18, otherwise the default character set of the server (5th constructor
  argument in MSH-18 notation such as `8859/1`, default `UNICODE UTF-8`); decoding is done by
  sb-sl7. `ISO IR6`, `ISO IR100` and `ISO IR192` count as `ASCII`, `8859/1` and `UNICODE UTF-8`. A
  message that cannot be decoded is read as UTF-8 and reported to the logger as a warning without
  content; an MSH-18 value that is not a character set of HL7 table 0211 is shown as
  `<invalid MSH-18>`. A default character set that is not supported is reported once when the
  server is created, and messages without MSH-18 are then read as UTF-8.
- Responses (ACKs) are always sent as UTF-8, whatever the character set of the message.
- Timeout with Auto-Response
- Supports bind to all Interfaces (0.0.0.0)
- Using Package [sb-sl7](https://github.com/sourceblock-ug/sb-sl7) for Message parsing

## Usage

```typescript
import { MLLPServer, mllpSendMessage } from "mllp-node-sl7";

// Optional, see "Logging". Without a logger nothing is logged. This one has no
// `trace`, so message content is never logged.
const logger = { info: console.info, warn: console.warn, error: console.error };

const server = new MLLPServer("0.0.0.0", 1234, logger, 600);

// Inbound messages. Without a response the default ACK is sent after the timeout.
server.on("hl7", (event) => {
  // event.id (MSH-10), event.msg (decoded text), event.hl7 (parsed sb-sl7 Message)
  server.sendResponse(event.id, "AA");
});

// Outbound messages
mllpSendMessage(
  "127.0.0.1",
  4321,
  "outbound-hl7-message",
  (err, ack, response) => {
    // ack is the MSA segment, response the complete answer
  },
);
```

Errors of a connection and of the server itself (a port that is already in use, for example) are
emitted as `hl7-error`. If listening fails, `hl7-ready` is not emitted. An error of the server is
logged only if nobody listens for `hl7-error`.

## Logging

The library never writes to the console. Pass a logger as third constructor argument (and as
last argument of `mllpSendMessage`); without one nothing is logged.

- An object with `trace`, `debug`, `info`, `warn` and `error` methods (`MllpLogger`) gets every
  entry on its level. Message content is passed to `trace` only; all other levels carry
  technical data such as the message id (MSH-10), the message type and remote addresses. A level
  the object does not have is silent.
- A plain function `(msg, ...data) => void` is still accepted. It receives everything except
  the `trace` output and therefore never sees message content.

HL7 messages usually contain patient data, so only enable `trace` where that is acceptable.

## Development

Development requires Node.js 22.13 or newer, or 24 (Vitest 5 and ESLint 10); the library itself
runs on Node.js 20 or newer.

```bash
npm install
npm test        # Vitest
npm run lint    # type check (npm run typecheck), ESLint and Prettier
npm run build   # compiles to dist/
```

Original Readme:

[![NPM](https://nodei.co/npm/mllp-node.png)](https://nodei.co/npm/mllp-node/)

[![Build Status](https://travis-ci.org/amida-tech/mllp.svg)](https://travis-ci.org/amida-tech/mllp)
[![Coverage Status](https://coveralls.io/repos/amida-tech/mllp/badge.png)](https://coveralls.io/r/amida-tech/mllp)

HL7's MLLP (Minimum Lower Layer Protocol) server implementation in Node.js.

Listen on predefined port for HL7 messages in format:

```
<VT>[HL7 Message]<FS><CR>
```

- [HL7 MLP minimul layer protocol defined](http://www.hl7standards.com/blog/2007/05/02/hl7-mlp-minimum-layer-protocol-defined/)
- [ACK message](http://www.hl7standards.com/blog/2007/02/01/ack-message-original-mode-acknowledgement/)

## Quick up and running guide

### Prerequisites

- Node.js (v0.10+) and NPM
- Grunt.js

```
# you need Node.js and Grunt.js installed

# install dependencies and build
npm install
grunt
```

## Usage

See `example.js`:

```javascript
var mllp = require("mllp-node");

var server = new mllp.MLLPServer("127.0.0.1", 1234);

// Subscribe to inbound messages
server.on("hl7", function (data) {
  console.log("received payload:", data);
});

// Send outbound messages
server.send("127.0.0.1", 4321, "outbound-hl7-message", function (err, ackData) {
  // async callback code here
});
```

## Contributing

Contributors are welcome. See issues on [GitHub issues](https://github.com/amida-tech/mllp/issues)

## Release Notes

See release notes [here] (./RELEASENOTES.md)

## License

Licensed under [Apache 2.0](./LICENSE)
