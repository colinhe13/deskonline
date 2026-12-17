import { AccessToken } from "livekit-server-sdk";
import { config } from "../config.js";

export class LiveKitService {
  private apiKey: string;
  private apiSecret: string;
  private publicUrl: string;

  constructor() {
    this.apiKey = config.livekitApiKey;
    this.apiSecret = config.livekitApiSecret;
    this.publicUrl = config.livekitPublicUrl;
  }

  async generateToken(
    roomName: string,
    identity: string,
    username: string,
  ): Promise<string> {
    const at = new AccessToken(this.apiKey, this.apiSecret, {
      identity,
      name: username,
      ttl: "24h",
    });
    at.addGrant({
      roomJoin: true,
      room: roomName,
      canPublish: true,
      canSubscribe: true,
      canPublishData: false,
    });
    return await at.toJwt();
  }

  /** LiveKit is optional; without url/key/secret the server skips voice tokens. */
  isConfigured(): boolean {
    return Boolean(this.apiKey && this.apiSecret && this.publicUrl);
  }

  getRoomName(tableRoomId: string): string {
    return `table-${tableRoomId}`;
  }

  getClientUrl(): string {
    return this.publicUrl;
  }
}

export const livekitService = new LiveKitService();
