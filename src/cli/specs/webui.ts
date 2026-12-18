import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'

export const WEBUI_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['webui'],
    summary: 'Show the self-hosted WebUI status and browser access URL',
    usage: 'orca webui [--json]',
    allowedFlags: [...GLOBAL_FLAGS],
    notes: [
      'The WebUI lets a browser open the bundled Orca web client on this server without a pairing link. The URL carries an access key; treat it like a password.',
      'Enable it with `orca webui on`, rotate the key with `orca webui rotate`, and disable it with `orca webui off`.'
    ],
    examples: ['orca webui', 'orca webui --json']
  },
  {
    path: ['webui', 'on'],
    summary: 'Enable browser access to the Orca web client on this server',
    usage: 'orca webui on [--json]',
    allowedFlags: [...GLOBAL_FLAGS],
    notes: [
      'Mints (or reuses) the WebUI access key in this profile and prints the browser URL. Stop the running Orca first so it picks the key up on the next start.',
      'A browser that opens the URL mints its own runtime-scope pairing device; manage it later with `orca pair devices` / `orca pair revoke`.'
    ],
    examples: ['orca webui on']
  },
  {
    path: ['webui', 'rotate'],
    summary: 'Replace the WebUI access key and print the new browser URL',
    usage: 'orca webui rotate [--json]',
    allowedFlags: [...GLOBAL_FLAGS],
    destructive: true,
    notes: [
      'Old URLs stop working immediately; browsers that already paired keep their access until revoked with `orca pair revoke`.'
    ],
    examples: ['orca webui rotate']
  },
  {
    path: ['webui', 'off'],
    summary: 'Disable browser access and remove the WebUI access key',
    usage: 'orca webui off [--json]',
    allowedFlags: [...GLOBAL_FLAGS],
    destructive: true,
    notes: ['Devices that already paired through the WebUI keep their access until revoked.'],
    examples: ['orca webui off']
  }
]
