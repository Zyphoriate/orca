import {
  ORCAD_LOOPBACK_BIND_HOST,
  resolveOrcadBindHost
} from '../../../shared/remote-runtime/orcad-lifecycle/orcad-bind-address'
import { webuiServeBindHost } from '../../../shared/webui/webui-settings-store'

/** `--bind` is the operator's word; otherwise an enabled LAN WebUI pins the interface it asked for. */
export function resolveOrcadServeBindHost(
  rawBind: string | undefined,
  userDataPath: string
): string {
  if (rawBind !== undefined) {
    return resolveOrcadBindHost(rawBind)
  }
  return webuiServeBindHost(userDataPath) ?? ORCAD_LOOPBACK_BIND_HOST
}
