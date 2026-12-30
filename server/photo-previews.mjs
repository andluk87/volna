import {execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const script = fileURLToPath(new URL('./photo-preview.py', import.meta.url));
const supported = new Set(['image/jpeg', 'image/png', 'image/webp']);

function render(path) {
  return new Promise(resolve => {
    execFile('python3', ['-I', script, path], {
      encoding: 'buffer', timeout: 4500, maxBuffer: 512 * 1024, killSignal: 'SIGKILL'
    }, (error, bytes) => {
      if (error || !bytes?.length) return resolve(null);
      if (bytes[0] === 255 && bytes[1] === 216) return resolve({bytes, mime:'image/jpeg'});
      if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP')
        return resolve({bytes, mime:'image/webp'});
      resolve(null);
    });
  });
}

// Authorization happens separately on every read. No derivatives in backups or on disk.
export function photoPreviews(generate = render) {
  const cache = new Map(), pending = new Map(), queue = [];
  let active = 0, size = 0;
  function pump() {
    while (active < 2 && queue.length) {
      const job = queue.shift();
      active++;
      Promise.resolve().then(() => generate(job.path)).catch(() => null).then(result => {
        const {id} = job;
        const value = result && result.bytes.length < job.originalSize * 0.85 ? result : null;
        if (pending.get(id) === job) {
          pending.delete(id);
          cache.set(id, value);
          size += value?.bytes.length ?? 0;
          while (size > 16 * 1024 * 1024 || cache.size > 256) forget(cache.keys().next().value);
        }
        active--;
        job.finish(value);
        pump();
      });
    }
  }
  function forget(id) {
    size -= cache.get(id)?.bytes.length ?? 0;
    cache.delete(id);
    pending.delete(id);
  }
  function get(file, path) {
    if (!supported.has(file.mime) || file.size < 192 * 1024 || file.size > 32 * 1024 * 1024) return null;
    const id = file.id;
    if (cache.has(id)) {
      const value = cache.get(id);
      cache.delete(id);
      cache.set(id, value);
      return value;
    }
    if (pending.has(id)) return pending.get(id).promise;
    if (queue.length >= 12) return null;
    const {promise, resolve} = Promise.withResolvers();
    const job = {id, path, originalSize:file.size, promise, finish:resolve};
    pending.set(id, job);
    queue.push(job);
    pump();
    return promise;
  }
  return {get, forget};
}
