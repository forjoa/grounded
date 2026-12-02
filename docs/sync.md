# Sync and offline

## How sync works

Every change is saved locally first and then synced to our servers within a few seconds. Nimbus uses per-paragraph merging, so two people editing different paragraphs of the same note never overwrite each other.

## Working offline

The desktop and mobile apps work fully offline. Changes are queued and uploaded when the device reconnects. Attachments added offline are uploaded after the text changes.

## Conflicts

If two people edit the same paragraph while one of them is offline, Nimbus keeps both versions: the incoming one is inserted below the original, marked with a yellow "Conflict" label, so nothing is lost. Resolve it by deleting the version you don't want.

## Sync is stuck

If the sync indicator keeps spinning for more than a few minutes, check that you are signed in and that the device clock is correct, since a wrong clock makes our servers reject requests. Then try Settings › Advanced › Force full sync. As a last resort, sign out and back in: unsynced changes are kept on the device and uploaded afterwards.
