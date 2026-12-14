'use strict';

const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');

const assets = new Map([
  ['/improved', ['LR8-site-improved.html', 'text/html']],
  ['/test', ['LR8-test.html', 'text/html']],
  ['/', ['index.html', 'text/html']],
  ['/index.html', ['index.html', 'text/html']],
  ['/style.css', ['style.css', 'text/css']],
  ['/lab8.css', ['lab8.css', 'text/css']],
  ['/weather.js', ['weather.js', 'text/javascript']],
  ['/lab8.js', ['lab8.js', 'text/javascript']]
]);

const server = createServer(async (request, response) => {
  const asset = assets.get(request.url.split('?', 1)[0]);
  if (!asset) {
    response.writeHead(404).end();
    return;
  }

  const [name, type] = asset;
  try {
    const body = await readFile(join(__dirname, 'static', name));
    response.writeHead(200, {
      'Content-Type': type + '; charset=utf-8',
      'Cache-Control': 'no-store'
    }).end(request.method === 'HEAD' ? undefined : body);
  } catch (error) {
    console.error(error);
    response.writeHead(500).end();
  }
});

server.listen(0, '127.0.0.1', () => {
  console.log('http://127.0.0.1:' + server.address().port + '/');
});

