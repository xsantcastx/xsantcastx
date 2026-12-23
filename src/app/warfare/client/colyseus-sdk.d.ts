/** The part of @colyseus/sdk that net.ts uses (see colyseus-sdk.js). */
export interface FrontRoomConnection {
  readonly roomId: string;
  readonly sessionId: string;
  readonly reconnection: { enabled: boolean };
  send(type: string, payload?: unknown): void;
  onMessage<T = unknown>(type: string, cb: (payload: T) => void): () => void;
  onLeave(cb: (code: number) => void): void;
  leave(consented?: boolean): Promise<number>;
}

export declare class Client {
  constructor(endpoint: string);
  joinOrCreate(roomName: string, options?: Record<string, unknown>): Promise<FrontRoomConnection>;
}
