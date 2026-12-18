// One policy for every host list a browser window may show: the viewer's machine is not a host.
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import {
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { isWebClientRuntime } from '../../../../../shared/execution-host/web-client-host-label'

/** True when this window is the served web client, so `local` names no computer that can run work. */
export function clientSuppressesLocalExecutionHost(): boolean {
  return isWebClientLocation() || isWebClientRuntime()
}

/** Whether `hostId` points at the viewer's own machine rather than a server this app can reach. */
export function isLocalExecutionHostId(hostId: string | null | undefined): boolean {
  if (!hostId) {
    return false
  }
  return hostId === LOCAL_EXECUTION_HOST_ID || parseExecutionHostId(hostId)?.kind === 'local'
}

/**
 * Drop the local row from a host choice list, keeping desktop behaviour untouched. The web client
 * already lists the server it paired to, so a second row named after the viewer's OS would offer a
 * computer that runs nothing.
 */
export function withoutLocalExecutionHost<T>(
  hosts: readonly T[],
  hostIdOf: (host: T) => string | null | undefined
): T[] {
  if (!clientSuppressesLocalExecutionHost()) {
    return [...hosts]
  }
  return hosts.filter((host) => !isLocalExecutionHostId(hostIdOf(host)))
}

/** Same filter for bare execution-host ids. */
export function withoutLocalExecutionHostIds(hostIds: readonly string[]): string[] {
  if (!clientSuppressesLocalExecutionHost()) {
    return [...hostIds]
  }
  return hostIds.filter((hostId) => !isLocalExecutionHostId(hostId))
}
