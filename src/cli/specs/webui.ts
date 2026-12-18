import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'

export const WEBUI_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['webui'],
    summary: 'Show the self-hosted WebUI status and browser access URLs',
    usage: 'orca webui [--port <n>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'port'],
    valueFlags: ['port'],
    notes: [
      'The WebUI lets a browser open the bundled Orca web client on this server without a pairing link. The URL carries an access key; treat it like a password.',
      'Enable it with `orca webui on`, open it from the LAN with `orca webui on --bind lan`, rotate the key with `orca webui rotate`, and disable it with `orca webui off`.',
      'Prints the local URL plus the network URL when one is configured, and says whether the running server already answers on that address.',
      'ORCA_WEBUI_BIND and ORCA_WEBUI_PUBLIC_URL override the saved values for one start, for a service unit that pins one host.'
    ],
    examples: ['orca webui', 'orca webui --json']
  },
  {
    path: ['webui', 'on'],
    summary: 'Enable browser access to the Orca web client on this server',
    usage: 'orca webui on [--bind <ip|lan>] [--public-url <url>] [--port <n>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'bind', 'public-url', 'port'],
    valueFlags: ['bind', 'public-url', 'port'],
    notes: [
      'Mints (or reuses) the WebUI access key in this profile and prints the browser URL. Stop the running Orca first so it picks the new settings up on the next start.',
      'A browser that opens the URL mints its own runtime-scope pairing device; manage it later with `orca pair devices` / `orca pair revoke`.',
      '--bind is the interface the runtime listens on: a literal IP (0.0.0.0, 192.168.1.20, a Tailscale address), or lan/all as 0.0.0.0 and local/none for loopback only. It accepts no hostname, because DNS decides which interface would be bound.',
      '--public-url is the address browsers are told to open and what a minted offer advertises, e.g. http://192.168.1.20:6768 or https://orca.example.com behind a reverse proxy. It does not change what is bound.',
      '--port only prints the URL for a listener on a non-default port; use `orca serve --port` to choose the port.',
      'A device minted by a browser that connected over the network is recorded with network reach, so it keeps working after it reconnects from another address.',
      'Binding a network interface puts the access key on the wire in plaintext HTTP unless --public-url is an https:// address served through a TLS-terminating proxy. Rotate the key with `orca webui rotate` to withdraw access.'
    ],
    examples: [
      'orca webui on',
      'orca webui on --bind lan',
      'orca webui on --bind 0.0.0.0 --public-url http://192.168.1.20:6768',
      'ORCA_WEBUI_BIND=0.0.0.0 orca serve'
    ]
  },
  {
    path: ['webui', 'rotate'],
    summary: 'Replace the WebUI access key and print the new browser URL',
    usage: 'orca webui rotate [--json]',
    allowedFlags: [...GLOBAL_FLAGS],
    destructive: true,
    notes: [
      'Old URLs stop working immediately; browsers that already paired keep their access until revoked with `orca pair revoke`.',
      'The saved --bind and --public-url stay as they were.'
    ],
    examples: ['orca webui rotate']
  },
  {
    path: ['webui', 'off'],
    summary: 'Disable browser access and remove the WebUI access key',
    usage: 'orca webui off [--json]',
    allowedFlags: [...GLOBAL_FLAGS],
    destructive: true,
    notes: [
      'Devices that already paired through the WebUI keep their access until revoked.',
      'This also forgets the saved bind and public URL, so the next start listens on this computer only.'
    ],
    examples: ['orca webui off']
  }
]
