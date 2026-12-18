import { WS_BIND_HOST_LOOPBACK } from '../../runtime/rpc/server/runtime-rpc-pairing-types'
import type { ServeOptions } from './serve-options'

/** Undefined keeps the runtime's own choice: all interfaces for serve, loopback until pairing for the desktop. */
export function resolveServePinnedBindHost(input: {
  orcadSidecar: boolean
  serveOptions: Pick<ServeOptions, 'bind'> | null | undefined
  /** `orca webui on --bind`: an explicit LAN bind counts as a pin, so pairing cannot widen past it. */
  webuiBindHost?: string | null
}): string | undefined {
  // orcad reaches its browser sidecar only over the Unix socket / named pipe; keep its WS off the network (#31895).
  if (input.orcadSidecar) {
    return WS_BIND_HOST_LOOPBACK
  }
  return input.serveOptions?.bind ?? input.webuiBindHost ?? undefined
}
