#!/bin/sh
# Run only against local Docker. No production Compose project, certificates, or .env.
set -eu
cd "$(dirname "$0")/.."
socket=${DOCKER_HOST:-}
if [ -n "${DOCKER_CONTEXT:-}" ] || [ -z "$socket" ]; then
  socket=$(docker context inspect --format '{{.Endpoints.docker.Host}}')
fi
case "$socket" in
  unix://*) ;;
  *) echo 'The TURN integration test requires a local Docker socket.' >&2; exit 1 ;;
esac
image=$(awk '/image: coturn\/coturn:/{print $2;exit}' compose.yaml)
[ -n "$image" ] || { echo 'Missing coturn image in compose.yaml.' >&2; exit 1; }
VOLNA_TEST_TURN_SECRET=$(node -p "require('node:crypto').randomBytes(32).toString('hex')")
VOLNA_TEST_TURN_PORT=$(node -e 'const s=require("node:net").createServer();s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
export VOLNA_TEST_TURN_SECRET VOLNA_TEST_TURN_PORT

# Publish the TURN port only on the host loopback. Both relay sockets live on the
# container's own loopback so TURN can only send data to the test container.
turn=$(docker --host "$socket" run --rm -d --network bridge --entrypoint /bin/sh \
  -p "127.0.0.1:$VOLNA_TEST_TURN_PORT:3478/tcp" -p "127.0.0.1:$VOLNA_TEST_TURN_PORT:3478/udp" \
  -e VOLNA_TEST_TURN_SECRET "$image" -ec '
    umask 077
    printf "static-auth-secret=%s\n" "$VOLNA_TEST_TURN_SECRET" > /tmp/volna-test.conf
    unset VOLNA_TEST_TURN_SECRET
    exec turnserver -c /tmp/volna-test.conf --no-tls --no-multicast-peers --no-tcp-relay \
      --allow-loopback-peers --denied-peer-ip=0.0.0.0-255.255.255.255 --allowed-peer-ip=127.0.0.1 \
      --listening-ip=0.0.0.0 --relay-ip=127.0.0.1 --listening-port=3478 --min-port=54100 --max-port=54150 \
      --realm=volna.test --use-auth-secret --fingerprint --log-file=stdout --pidfile=/tmp/coturn.pid
  ')
trap 'docker --host "$socket" stop -t 3 "$turn" >/dev/null 2>&1 || true' EXIT
trap 'exit 1' HUP INT TERM
node tests/call-recovery-ui.mjs
