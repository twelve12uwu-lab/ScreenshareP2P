const WebSocket = require('ws');

const server = new WebSocket.Server({ port: 8080 });

let clients = [];

server.on('connection', (ws) => {
  console.log('新客户端连接');
  clients.push(ws);

  ws.on('message', (message) => {
    console.log('收到消息:', message.toString());
    // 广播消息到所有其他客户端
    clients.forEach(client => {
      if (client !== ws && client.readyState === WebSocket.OPEN) {
        client.send(message.toString());
      }
    });
  });

  ws.on('close', () => {
    console.log('客户端断开连接');
    clients = clients.filter(client => client !== ws);
  });
});

console.log('WebSocket信令服务器运行在端口 8080');