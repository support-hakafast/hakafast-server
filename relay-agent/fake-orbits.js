'use strict';
// Fake Orbits for testing: serves sample-endurance.log over TCP, like the real RMonitor output.
//   node fake-orbits.js [port] [speed]
const fs = require('fs');
const net = require('net');
const path = require('path');

const port = Number(process.argv[2]) || 50000;
const speed = Number(process.argv[3]) || 10;
const lines = fs.readFileSync(path.join(__dirname, 'sample-endurance.log'), 'utf8')
  .split(/\r?\n/)
  .filter(Boolean)
  .map((line) => ({ at: Date.parse(line.split('\t')[0]), text: line.slice(line.indexOf('\t') + 1) }));

net.createServer((socket) => {
  console.log('[fake-orbits] client connected');
  let i = 0;
  let timer;
  const next = () => {
    socket.write(`${lines[i].text}\r\n`);
    i += 1;
    if (i < lines.length) timer = setTimeout(next, Math.max(0, lines[i].at - lines[i - 1].at) / speed);
  };
  socket.on('error', () => {});
  socket.on('close', () => clearTimeout(timer));
  next();
}).listen(port, () => console.log(`[fake-orbits] port ${port}, speed x${speed}, ${lines.length} lines`));
