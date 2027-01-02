Nexus K backend 0.2.26: built from upstream Nexus backend 0.2.25 (commit b109fdc) plus Nexus K's own party and messaging patches, with security fixes in its dependencies.

- **Game updates recover.** When an update of an encrypted game finds its checkpoint missing, the backend checks that the game's program on disk is unchanged and carries on instead of stopping. Updates made of many small pieces download more of them at once when the stream limit is Auto.
- **More add-ons per game.** Games can use up to 128 add-on folders instead of 64 when the runtime supports it, and long lists of folders with non-English names are no longer cut short.
- **Security fixes.** Twenty-two known security issues in the backend's libraries are fixed, among them in TLS (rustls), certificate checks, JSON parsing, URL handling and networking, by moving only those libraries to their fixed releases.
- **Newer compiler.** Built with Rust 1.101.0.
- **Nexus K extras kept:** game invites, kick from party, party visibility and photos in messages. Sign-ins stay in the system keyring, so you stay signed in after updating.

Built from source with Rust 1.101.0; the corresponding source with vendored dependencies is attached. GPL-3.0.
