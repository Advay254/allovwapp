# Licensing

AllovWapp is source available under the Elastic License 2.0. The full text is in the `LICENSE` file. This page says the same thing in plain words. It is not legal advice. If a decision depends on it, read the license itself or ask a lawyer.

## What you may do

- Use AllovWapp for your own purposes, including inside a business.
- Run it on your own server or any host you control.
- Read the code, change it and run your changed copy.
- Share copies, as long as the recipient also gets the license text and your changes carry a notice that you modified them.

## What you may not do

- Offer AllovWapp to other people as a hosted or managed service, where they get access to a substantial part of its features.
- Move, change, disable or work around license key functionality, or hide features that a license key protects.
- Remove or hide the licensing, copyright or other notices in the software.

## Source available is not open source

The Elastic License 2.0 is not an open source license as the Open Source Initiative defines the term, because it limits some uses. The code is open to read and change, and the limits above are the whole of the restrictions.

## Contributing

Contributions are licensed under the same license, and contributors let the project owner relicense them. See `CONTRIBUTING.md`.

## Licences of the dependencies

`THIRD_PARTY_NOTICES.md` in the repository root lists every production dependency with its version and licence, generated from the real dependency tree by `npm run notices`. Most are MIT, ISC, Apache-2.0, BSD or BlueOak. These need your attention if you distribute a copy of the software or a Docker image:

- `@ffmpeg-installer/linux-x64` (GPLv3) and `@ffmpeg-installer/ffmpeg` (LGPL-2.1): a separate ffmpeg program, a 2018 build, that the service starts as its own process. If you distribute something that contains it, follow the GPL for that program, including offering its source. To avoid shipping it, install your own ffmpeg and set `FFMPEG_PATH`. A current system ffmpeg is also the safer choice, because the bundled build is old.
- `node-webpmux` (LGPL-3.0-or-later) and the `@img/sharp-*` packages with libvips (LGPL-3.0-or-later): unmodified, installed from npm and replaceable. Keep their licence texts with what you distribute.
- `@fontsource/*` (OFL-1.1) and `caniuse-lite` (CC-BY-4.0): fonts and data. Keep their notices.

Running the service for yourself does not trigger these duties. This is a summary, not legal advice.
