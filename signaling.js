// signaling.js - 支持房间状态缓存的信令服务器
const WebSocket = require('ws');
const server = new WebSocket.Server({ port: 8080 });

// 存储房间信息
// rooms: { roomId: { clients: Set, offer: null, answerer: null } }
const rooms = new Map();

server.on('connection', (ws) => {
    console.log('新客户端连接');
    ws.roomId = null;
    ws.role = null; // 'initiator' 或 'viewer'
    
    ws.on('message', (message) => {
        try {
            const data = JSON.parse(message);
            console.log(`[${new Date().toLocaleTimeString()}] 收到消息:`, data.type, '房间:', data.roomId);
            
            switch (data.type) {
                case 'join':
                    handleJoin(ws, data);
                    break;
                    
                case 'offer':
                    handleOffer(ws, data);
                    break;
                    
                case 'answer':
                    handleAnswer(ws, data);
                    break;
                    
                case 'candidate':
                    handleCandidate(ws, data);
                    break;
                    
                case 'stop':
                    handleStop(ws, data);
                    break;
                    
                default:
                    console.log('未知消息类型:', data.type);
            }
        } catch (err) {
            console.error('解析消息出错:', err.message);
        }
    });
    
    ws.on('close', () => {
        console.log('客户端断开');
        if (ws.roomId && rooms.has(ws.roomId)) {
            const room = rooms.get(ws.roomId);
            room.clients.delete(ws);
            
            // 如果是发起方断开，清理整个房间
            if (ws.role === 'initiator') {
                console.log(`共享端断开，清理房间 ${ws.roomId}`);
                rooms.delete(ws.roomId);
            } else if (room.clients.size === 0) {
                rooms.delete(ws.roomId);
                console.log(`房间 ${ws.roomId} 已清空`);
            }
        }
    });
});

function handleJoin(ws, data) {
    const roomId = data.roomId;
    ws.roomId = roomId;
    
    if (!rooms.has(roomId)) {
        // 新房间
        rooms.set(roomId, { clients: new Set(), offer: null, answerer: null });
    }
    
    const room = rooms.get(roomId);
    room.clients.add(ws);
    
    console.log(`客户端加入房间 ${roomId}，当前房间人数: ${room.clients.size}`);
    
    // 如果房间已经有Offer，立即发送给新加入的客户端
    if (room.offer && room.answerer !== ws) {
        console.log(`房间 ${roomId} 已有Offer，发送给新加入的客户端`);
        ws.send(JSON.stringify({
            type: 'offer',
            sdp: room.offer.sdp,
            roomId: roomId
        }));
        
        // 同时发送之前收集的ICE候选
        if (room.candidates && room.candidates.length > 0) {
            console.log(`发送 ${room.candidates.length} 个ICE候选`);
            room.candidates.forEach(candidate => {
                ws.send(JSON.stringify({
                    type: 'candidate',
                    candidate: candidate,
                    roomId: roomId
                }));
            });
        }
    }
}

function handleOffer(ws, data) {
    const roomId = data.roomId;
    if (!rooms.has(roomId)) {
        console.log(`房间 ${roomId} 不存在，创建中`);
        rooms.set(roomId, { clients: new Set(), offer: null, candidates: [] });
    }
    
    const room = rooms.get(roomId);
    room.offer = { sdp: data.sdp };
    ws.role = 'initiator';
    
    console.log(`收到Offer，房间 ${roomId}，当前客户端数: ${room.clients.size}`);
    
    // 转发给房间内所有其他客户端
    room.clients.forEach(client => {
        if (client !== ws && client.readyState === WebSocket.OPEN) {
            console.log(`转发Offer给观看端`);
            client.send(JSON.stringify({
                type: 'offer',
                sdp: data.sdp,
                roomId: roomId
            }));
        }
    });
}

function handleAnswer(ws, data) {
    const roomId = data.roomId;
    if (!rooms.has(roomId)) {
        console.log(`房间 ${roomId} 不存在`);
        return;
    }
    
    const room = rooms.get(roomId);
    ws.role = 'viewer';
    room.answerer = ws;
    
    console.log(`收到Answer，转发给共享端`);
    
    // 转发给共享端（发起方）
    room.clients.forEach(client => {
        if (client.role === 'initiator' && client.readyState === WebSocket.OPEN) {
            client.send(JSON.stringify({
                type: 'answer',
                sdp: data.sdp,
                roomId: roomId
            }));
        }
    });
}

function handleCandidate(ws, data) {
    const roomId = data.roomId;
    if (!rooms.has(roomId)) {
        console.log(`房间 ${roomId} 不存在`);
        return;
    }
    
    const room = rooms.get(roomId);
    
    // 缓存ICE候选（供后加入的客户端使用）
    if (!room.candidates) {
        room.candidates = [];
    }
    room.candidates.push(data.candidate);
    // 只保留最近的20个候选
    if (room.candidates.length > 20) {
        room.candidates.shift();
    }
    
    // 转发给房间内其他客户端
    room.clients.forEach(client => {
        if (client !== ws && client.readyState === WebSocket.OPEN) {
            client.send(JSON.stringify({
                type: 'candidate',
                candidate: data.candidate,
                roomId: roomId
            }));
        }
    });
}

function handleStop(ws, data) {
    const roomId = data.roomId;
    if (!rooms.has(roomId)) {
        return;
    }
    
    console.log(`收到停止信号，清理房间 ${roomId}`);
    
    const room = rooms.get(roomId);
    room.clients.forEach(client => {
        if (client !== ws && client.readyState === WebSocket.OPEN) {
            client.send(JSON.stringify({
                type: 'stop',
                roomId: roomId
            }));
        }
    });
    
    rooms.delete(roomId);
}

console.log('信令服务器已启动，地址: ws://localhost:8080');
console.log('支持房间缓存，观看端可以后加入');