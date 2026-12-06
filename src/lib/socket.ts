import { io, type Socket } from 'socket.io-client';
import { auth } from './firebase';

let socketInstance: Socket | null = null;

export function getSocket(): Socket {
  if (!socketInstance) {
    socketInstance = io({
      path: '/socket.io',
      transports: ['websocket', 'polling'],
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 1000,
      auth: async (cb) => {
        try {
          const token = await auth.currentUser?.getIdToken();
          cb({ token: token || '' });
        } catch {
          cb({ token: '' });
        }
      },
    });
  }
  return socketInstance;
}

export function disconnectSocket() {
  if (socketInstance) {
    socketInstance.disconnect();
    socketInstance = null;
  }
}
