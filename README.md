mllp
====

Fork, for original Readme see below!

# Install:

[![NPM](https://nodei.co/npm/mllp-node-sl7.png)](https://nodei.co/npm/mllp-node-sl7/)

Changes:

- Multi Message Support on a single Socket Connection
- Basic Character Encoding Support
- Timeout with Auto-Response
- Supports bind to all Interfaces (0.0.0.0)
- Using Package [sb-sl7](https://github.com/sourceblock-ug/sb-sl7) for Message parsing

## Usage

```typescript
import { MLLPServer, mllpSendMessage } from "mllp-node-sl7";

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

## Logging

The library never writes to the console. Pass a logger as third constructor argument (and as
last argument of `mllpSendMessage`); without one nothing is logged.

- An object with `trace`, `debug`, `info`, `warn` and `error` methods (`MllpLogger`) gets every
  entry on its level. Message content is passed to `trace` only; all other levels carry
  technical data such as the message id (MSH-10), the message type and remote addresses.
- A plain function `(msg, ...data) => void` is still accepted. It receives everything except
  the `trace` output and therefore never sees message content.

HL7 messages usually contain patient data, so only enable `trace` where that is acceptable.

## Development

Requires Node.js 20 or newer.

```bash
npm install
npm test        # Vitest
npm run lint    # ESLint and Prettier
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
