Nexus K backend 0.2.25: built from upstream Nexus backend's main branch after 0.2.24 (commit 87f8d11; upstream has not tagged a release with these fixes yet) plus Nexus K's own party and messaging patches.

- **Game invites no longer break the invite list.** An invite without join details (some current-activity invites) used to make the whole list fail. Now only that invite is skipped and the others still show.
- **Party invitations are checked before joining.** The backend makes sure an invitation still points to the same party before joining it, and tells an expired invitation apart from other failures.
- **Clearer download failures.** A failed download keeps its first real error, and disk problems are named: drive full, quota used up, read-only drive or no permission to write.
- **Runs on more processors.** The backend no longer needs the AES-NI processor feature on x86-64.
- **Sign-ins stay where they are.** Nexus K keeps the system keyring, so you stay signed in after updating.
- **Nexus K extras kept:** game invites, kick from party, party visibility and photos in messages.

Built from source with Rust 1.99.0; the corresponding source with vendored dependencies is attached. GPL-3.0.
