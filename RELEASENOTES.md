# MLLP Release Notes

# v1.0.0 - December 12, 2014

This is the initial release of this library.

- Basic listener server compliant with HL7's MLLP standard
- Sends AA acknowledgement
- Access to HL7 messages/data via EventEmitter

# v2.0.0 - September 25 , 2018

- Set minimum node version to be 8
- Large message support

# v2.1.1 - Juli 24 , 2023

- added Socket-Termination on server.close()
- Switched to eslint & prettier and Updated code accordingly
- updated dependencies

# v2.1.2 - Juli 24 , 2023

- switched to @sourceblock-ug/sb-sl7, Version 2.0.17; added cleanup on handleAck();
- added default Response as Param to Constructor

# v2.1.3 - Mar 28 , 2024

- fixed a Bug with the Buffer handling on parallel Socket-Connections

# v2.2.0

- Logging: the logger may be an object with `trace`, `debug`, `info`, `warn` and `error`. Message
  content is passed to `trace` only. A plain log function is still accepted and no longer receives
  message content. Late responses are logged with the message id instead of the whole event.
- The library no longer writes to the console: without a logger nothing is logged (before:
  `console.log`), and decoding errors go to the logger as a warning (before: `console.error`).
- Fixed: objects whose `render` method lives on the prototype, such as an sb-sl7 `Message`, are
  rendered before sending.
- Packaging: compiled output moved from `src` to `dist`; requires Node.js 20 or newer.
- Tooling: Vitest, TypeScript 6, ESLint 10 with typescript-eslint, Prettier 3. The tests now
  assert on received messages and close their servers.
