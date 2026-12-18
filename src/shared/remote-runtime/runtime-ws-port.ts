/**
 * The runtime's default WebSocket port, kept out of the RPC server types module: that module's
 * type-only imports reach the whole runtime graph, and the CLI reads this number alone.
 */
export const DEFAULT_WS_PORT = 6768
