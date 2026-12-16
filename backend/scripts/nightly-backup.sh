#!/bin/sh
# Run from cron on one database host. The existing backup command restores and checks each dump.
set -eu
umask 077
cd "$(dirname "$0")/.."
mkdir -p ../backups
exec flock -n ../backups/nightly.lock node scripts/backup-live-db.js
