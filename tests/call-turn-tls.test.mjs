import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('standalone coturn enables TLS on TCP 443 and keeps DTLS disabled by default',()=>{
  const yaml=readFileSync(new URL('../compose.turn-tls.yaml',import.meta.url),'utf8');
  const args=yaml.split('\n').map(line=>line.match(/^\s*-\s+(--\S+)/)?.[1]).filter(Boolean);
  for(const arg of ['--tls-listening-port=443','--cert=/certs/fullchain.pem','--pkey=/certs/privkey.pem','--use-auth-secret']){
    assert.ok(args.includes(arg),`Missing coturn option ${arg}`);
  }
  // 4.18 rejects --no-dtls at startup. DTLS is opt-in, independent from TLS.
  for(const arg of ['--dtls','--no-dtls','--no-tls'])assert.ok(!args.includes(arg),`Unexpected coturn option ${arg}`);
});
