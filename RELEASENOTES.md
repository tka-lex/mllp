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
- A logger object may lack levels (winston, for example, has no `trace`); a missing level is silent.
- Errors of the server itself, such as a port that is already in use, are emitted as `hl7-error`
  and logged only if nobody listens for that event (before: always and only logged). `hl7-ready`
  is not emitted in that case.
- Fixed: a response sent with `sendResponse` or `response` is built from the decoded message,
  as the automatic response after the timeout already was. Before, the raw buffer was read again
  without the default character set of the server. Unchanged: the response is written as UTF-8,
  so a partner that does not use UTF-8 still reads umlauts in it wrongly.
- Character sets: decoding uses `decode` from @sourceblock-ug/sb-sl7 2.1.0 (now required,
  `^2.1.0`); the own decoder and the direct dependency on iconv-lite are gone. Unchanged: MSH-18
  wins, otherwise the default character set of the server applies, and a message that cannot be
  decoded is read as UTF-8 with a warning (character set only, no content). New: a character set
  that is not supported (before: silently read as UTF-8) is warned about the same way, with every
  such message; the name is matched without regard to case and surrounding spaces; `UNICODE` and
  `UTF-8` count as UTF-8, `ISO IR6` as ASCII, `ISO IR192` as UTF-8 and `ISO IR100` as `8859/1`
  (before: read as UTF-8); of a repeated MSH-18 the first entry counts. The warning names the
  character set only if it is one of HL7 table 0211, otherwise it says `<invalid MSH-18>` and the
  value goes to `trace`. A default character set that is not supported (an iconv name such as
  `ISO-8859-1`, for example) is warned about once when the server is created, and messages
  without MSH-18 are read as UTF-8 (before: silently read as UTF-8 as well).
- The logger parameters of `MLLPServer` and `mllpSendMessage` are typed `Partial<MllpLogger>`, so
  a logger without some levels is accepted by the compiler as well.
- Packaging: `dist` is cleaned and built on `npm pack` and `npm publish` (`prepack`), so no
  outdated files are published. `npm run lint` type-checks sources and tests first.
- Fixed: objects whose `render` method lives on the prototype, such as an sb-sl7 `Message`, are
  rendered before sending.
- Packaging: compiled output moved from `src` to `dist`; requires Node.js 20 or newer.
- Tooling: Vitest, TypeScript 6, ESLint 10 with typescript-eslint, Prettier 3. The tests now
  assert on received messages and close their servers.
