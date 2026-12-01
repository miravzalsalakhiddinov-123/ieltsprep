// Sends an audio file with HTTP Range support.
// Safari (all iPhones and iPads) refuses to play <audio> unless the server
// answers byte-range requests with 206 Partial Content, so a plain
// res.send(buffer) plays in Chrome but stays silent on iOS. This handles
// "Range: bytes=start-end" and falls back to a full 200 response.
const EXT_TYPES = { webm: 'audio/webm', m4a: 'audio/mp4', mp4: 'audio/mp4', aac: 'audio/aac', mp3: 'audio/mpeg', ogg: 'audio/ogg', oga: 'audio/ogg', wav: 'audio/wav' };

function audioType(key, stored) {
  if (stored && stored !== 'application/octet-stream' && !/^text\//.test(stored)) return stored.split(';')[0];
  const ext = String(key || '').split('.').pop().toLowerCase();
  return EXT_TYPES[ext] || 'audio/webm';
}

function sendMedia(req, res, buffer, contentType) {
  const total = buffer.length;
  res.set('Content-Type', contentType);
  res.set('Accept-Ranges', 'bytes');
  res.set('Cache-Control', 'private, max-age=3600');
  const range = req.headers.range;
  const m = range && /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!m || (m[1] === '' && m[2] === '')) {
    res.set('Content-Length', String(total));
    return res.status(200).end(buffer);
  }
  let start; let end;
  if (m[1] === '') { // suffix range: last N bytes
    start = Math.max(0, total - Number(m[2]));
    end = total - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? total - 1 : Math.min(Number(m[2]), total - 1);
  }
  if (start >= total || start > end) {
    res.set('Content-Range', `bytes */${total}`);
    return res.status(416).end();
  }
  res.set('Content-Range', `bytes ${start}-${end}/${total}`);
  res.set('Content-Length', String(end - start + 1));
  return res.status(206).end(buffer.subarray(start, end + 1));
}

module.exports = { sendMedia, audioType };
