const http = require('node:http');

function startGsiServer({
  port = 37015,
  host = '127.0.0.1',
  onPayload,
  onError = () => {},
  maxBodyBytes = 1024 * 1024,
} = {}) {
  const server = http.createServer((req, res) => {
    if (req.method !== 'POST') {
      res.writeHead(405);
      res.end();
      return;
    }

    let total = 0;
    let tooLarge = false;
    const chunks = [];

    req.on('data', (chunk) => {
      if (tooLarge) return;
      total += chunk.length;
      if (total > maxBodyBytes) {
        tooLarge = true;
        onError(new Error('body too large'));
        res.writeHead(413);
        res.end();
        return;
      }
      chunks.push(chunk);
    });

    req.on('error', (err) => onError(err));

    req.on('end', () => {
      if (tooLarge) return;

      let payload;
      try {
        payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch (err) {
        onError(err);
        res.writeHead(200);
        res.end();
        return;
      }

      try {
        onPayload(payload);
      } catch (err) {
        onError(err);
      }

      res.writeHead(200);
      res.end();
    });
  });

  return new Promise((resolve, reject) => {
    function onListenError(err) {
      server.removeListener('listening', onListening);
      reject(err);
    }

    function onListening() {
      server.removeListener('error', onListenError);
      resolve({
        server,
        close: () => new Promise((done) => server.close(() => done())),
      });
    }

    server.once('error', onListenError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
}

module.exports = { startGsiServer };
